import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SmartListsService } from '../sales-intel/smart-lists.service';
import { LeadScoringService } from '../sales-intel/lead-scoring.service';
import { escapeHtml, mergeTokens, slugify } from '../common/utils';
import { DeliveryService } from './delivery.service';
import * as D from './marketing.dto';

const MAX_AUDIENCE = 5000;

@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lists: SmartListsService,
    private readonly scoring: LeadScoringService,
    private readonly delivery: DeliveryService,
  ) {}

  // -------------------------------------------------------------- campaigns

  list(tenantId: string) { return this.prisma.campaign.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 200 }); }

  async get(tenantId: string, id: string) {
    const c = await this.prisma.campaign.findFirst({ where: { id, tenantId } });
    if (!c) throw new NotFoundException('Campaign not found');
    return c;
  }

  async create(tenantId: string, userId: string, dto: D.CampaignDto) {
    if (dto.channel === 'email' && !dto.subject) throw new BadRequestException('Email campaigns need a subject');
    await this.assertList(tenantId, dto.smartListId);
    return this.prisma.campaign.create({
      data: { tenantId, createdBy: userId, name: dto.name, channel: dto.channel, subject: dto.subject, content: dto.content, smartListId: dto.smartListId, scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : undefined, status: dto.scheduledAt ? 'scheduled' : 'draft' },
    });
  }

  async update(tenantId: string, id: string, dto: D.UpdateCampaignDto) {
    const c = await this.get(tenantId, id);
    if (!['draft', 'scheduled'].includes(c.status)) throw new ConflictException('Sent campaigns cannot be edited');
    await this.assertList(tenantId, dto.smartListId);
    return this.prisma.campaign.update({ where: { id }, data: { ...dto, scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : undefined } });
  }

  async remove(tenantId: string, id: string) {
    await this.get(tenantId, id);
    await this.prisma.campaign.delete({ where: { id } });
    return { deleted: true };
  }

  private async assertList(tenantId: string, id?: string) {
    if (!id) return;
    const l = await this.prisma.smartList.findFirst({ where: { id, tenantId } });
    if (!l) throw new BadRequestException('Unknown smart list');
    if (l.entityType !== 'contact') throw new BadRequestException('Campaign audiences must be contact lists');
  }

  /** Contacts that can receive this campaign: right address, not unsubscribed. */
  private async audience(tenantId: string, channel: 'email' | 'sms', smartListId: string | null) {
    const source = smartListId
      ? (await this.lists.results(tenantId, smartListId, MAX_AUDIENCE)).rows
      : await this.prisma.contact.findMany({ where: { tenantId }, take: MAX_AUDIENCE });
    const field = channel === 'email' ? 'email' : 'phone';
    return (source as any[]).filter((c) => !!c[field] && c.customFields?.unsubscribed !== true);
  }

  async audiencePreview(tenantId: string, id: string) {
    const c = await this.get(tenantId, id);
    if (c.channel === 'social') return { count: 0, sample: [] };
    const rows = await this.audience(tenantId, c.channel as 'email' | 'sms', c.smartListId);
    return { count: rows.length, sample: rows.slice(0, 5).map((r) => ({ id: r.id, name: `${r.firstName} ${r.lastName}`, email: r.email, phone: r.phone })) };
  }

  async send(tenantId: string, id: string) {
    const c = await this.get(tenantId, id);
    if (!['draft', 'scheduled'].includes(c.status)) throw new ConflictException('This campaign was already sent');
    if (c.channel === 'social') throw new ConflictException('Publishing to social networks needs a connected social account, which is not available yet');
    const channel = c.channel as 'email' | 'sms';
    const base = process.env.PUBLIC_API_URL?.replace(/\/$/, '');
    if (channel === 'email' && !base && !this.delivery.dryRun) {
      throw new BadRequestException('PUBLIC_API_URL must be set so emails can include unsubscribe and tracking links');
    }

    const people = await this.audience(tenantId, channel, c.smartListId);
    if (!people.length) throw new BadRequestException('The audience is empty (no matching contacts with a valid address who have not unsubscribed)');

    // claim the campaign so a double click cannot send twice
    const claimed = await this.prisma.campaign.updateMany({ where: { id, tenantId, status: { in: ['draft', 'scheduled'] } }, data: { status: 'sending' } });
    if (claimed.count !== 1) throw new ConflictException('This campaign is already being sent');

    await this.prisma.campaignRecipient.createMany({
      data: people.map((p) => ({ tenantId, campaignId: id, contactId: p.id, address: channel === 'email' ? p.email : p.phone })),
      skipDuplicates: true,
    });
    const recipients = await this.prisma.campaignRecipient.findMany({ where: { campaignId: id, status: 'queued' } });
    const byId = new Map(people.map((p) => [p.id, p]));

    let sent = 0, failed = 0;
    let firstError: string | undefined;
    for (let i = 0; i < recipients.length; i += 20) {
      const batch = recipients.slice(i, i + 20);
      const results = await Promise.all(batch.map(async (r) => {
        const p = byId.get(r.contactId)!;
        const values = { firstName: p.firstName, lastName: p.lastName, company: p.company, email: p.email };
        let html = mergeTokens(c.content, values, true);
        if (channel === 'email' && base) {
          html += `<p style="font-size:12px;color:#6b7280"><a href="${base}/api/v1/public/m/unsubscribe/${r.token}">Unsubscribe</a></p><img src="${base}/api/v1/public/m/open/${r.token}" width="1" height="1" alt="" />`;
        }
        const res = await this.delivery.deliver(channel, r.address!, mergeTokens(c.subject ?? c.name, values), channel === 'sms' ? html.replace(/<[^>]+>/g, '') : html);
        return { r, res };
      }));
      await this.prisma.$transaction(results.map(({ r, res }) =>
        this.prisma.campaignRecipient.update({ where: { id: r.id }, data: { status: res.ok ? 'sent' : 'failed', error: res.error ?? null } })));
      for (const { res } of results) { if (res.ok) sent++; else { failed++; firstError ??= res.error; } }
    }

    if (sent > 0) {
      await this.prisma.interaction.createMany({
        data: recipients.map((r) => ({ tenantId, channel, direction: 'outbound', subject: c.subject ?? c.name, contactId: r.contactId, outcome: 'none', metadata: { campaignId: id } })),
      });
    }
    await this.prisma.campaign.update({ where: { id }, data: sent > 0 ? { status: 'sent', sentAt: new Date() } : { status: 'draft' } });
    return { sent, failed, error: firstError ?? null, dryRun: this.delivery.dryRun };
  }

  async stats(tenantId: string, id: string) {
    await this.get(tenantId, id);
    const [total, sent, failed, opened, clicked, converted] = await Promise.all([
      this.prisma.campaignRecipient.count({ where: { campaignId: id } }),
      this.prisma.campaignRecipient.count({ where: { campaignId: id, status: 'sent' } }),
      this.prisma.campaignRecipient.count({ where: { campaignId: id, status: 'failed' } }),
      this.prisma.campaignRecipient.count({ where: { campaignId: id, openedAt: { not: null } } }),
      this.prisma.campaignRecipient.count({ where: { campaignId: id, clickedAt: { not: null } } }),
      this.prisma.campaignRecipient.count({ where: { campaignId: id, convertedAt: { not: null } } }),
    ]);
    const pct = (n: number) => (sent ? Math.round((n / sent) * 1000) / 10 : 0);
    return { total, sent, failed, opened, clicked, converted, openRate: pct(opened), clickRate: pct(clicked), conversionRate: pct(converted) };
  }

  async overview(tenantId: string) {
    const [campaigns, pages, recip] = await Promise.all([
      this.prisma.campaign.groupBy({ by: ['status'], where: { tenantId }, _count: { _all: true } }),
      this.prisma.landingPage.aggregate({ where: { tenantId }, _sum: { views: true, submissions: true }, _count: { _all: true } }),
      this.prisma.campaignRecipient.aggregate({ where: { tenantId, status: 'sent' }, _count: { _all: true } }),
    ]);
    const [opened, clicked, converted] = await Promise.all([
      this.prisma.campaignRecipient.count({ where: { tenantId, openedAt: { not: null } } }),
      this.prisma.campaignRecipient.count({ where: { tenantId, clickedAt: { not: null } } }),
      this.prisma.campaignRecipient.count({ where: { tenantId, convertedAt: { not: null } } }),
    ]);
    return {
      campaignsByStatus: Object.fromEntries(campaigns.map((c) => [c.status, c._count._all])),
      funnel: { sent: recip._count._all, opened, clicked, converted },
      landingPages: { count: pages._count._all, views: pages._sum.views ?? 0, submissions: pages._sum.submissions ?? 0 },
    };
  }

  // ----------------------------------------------------------- landing pages

  listPages(tenantId: string) { return this.prisma.landingPage.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' } }); }

  async createPage(tenantId: string, dto: D.LandingPageDto) {
    const base = slugify(dto.title);
    for (let i = 0; i < 6; i++) {
      try {
        return await this.prisma.landingPage.create({ data: { tenantId, slug: i ? `${base}-${i + 1}` : base, title: dto.title, headline: dto.headline, body: dto.body, ctaLabel: dto.ctaLabel ?? 'Submit', leadSource: dto.leadSource ?? 'landing_page', published: !!dto.published } });
      } catch (e: any) { if (e?.code !== 'P2002') throw e; }
    }
    throw new ConflictException('Could not create a unique page address');
  }

  async updatePage(tenantId: string, id: string, dto: D.UpdateLandingPageDto) {
    if (!(await this.prisma.landingPage.count({ where: { id, tenantId } }))) throw new NotFoundException('Landing page not found');
    return this.prisma.landingPage.update({ where: { id }, data: dto });
  }

  async removePage(tenantId: string, id: string) {
    if (!(await this.prisma.landingPage.count({ where: { id, tenantId } }))) throw new NotFoundException('Landing page not found');
    await this.prisma.landingPage.delete({ where: { id } });
    return { deleted: true };
  }

  // ------------------------------------------------------------------ public

  private async publicTenant(domain: string) {
    const t = await this.prisma.tenant.findUnique({ where: { domain: domain.toLowerCase() }, select: { id: true, name: true, status: true } });
    if (!t || t.status !== 'active') throw new NotFoundException('Not found');
    return t;
  }

  async publicPage(domain: string, slug: string, recipientToken?: string) {
    const t = await this.publicTenant(domain);
    const page = await this.prisma.landingPage.findFirst({ where: { tenantId: t.id, slug, published: true } });
    if (!page) throw new NotFoundException('Not found');
    await this.prisma.landingPage.update({ where: { id: page.id }, data: { views: { increment: 1 } } });
    if (recipientToken) await this.prisma.campaignRecipient.updateMany({ where: { token: recipientToken, tenantId: t.id, clickedAt: null }, data: { clickedAt: new Date() } });
    return { company: t.name, title: page.title, headline: page.headline, body: page.body, ctaLabel: page.ctaLabel };
  }

  async submit(domain: string, slug: string, dto: D.LandingSubmitDto) {
    if (dto.website) return { ok: true }; // honeypot
    const t = await this.publicTenant(domain);
    const page = await this.prisma.landingPage.findFirst({ where: { tenantId: t.id, slug, published: true } });
    if (!page) throw new NotFoundException('Not found');

    const email = dto.email.toLowerCase();
    let lead = await this.prisma.lead.findFirst({ where: { tenantId: t.id, email } });
    if (!lead) {
      lead = await this.prisma.lead.create({ data: { tenantId: t.id, firstName: dto.firstName, lastName: dto.lastName, email, phone: dto.phone, company: dto.company, leadSource: page.leadSource, status: 'new' } });
    }
    await this.prisma.$transaction([
      this.prisma.interaction.create({ data: { tenantId: t.id, channel: 'web_form', direction: 'inbound', subject: `Form: ${page.title}`, leadId: lead.id, outcome: 'none' } }),
      this.prisma.landingPage.update({ where: { id: page.id }, data: { submissions: { increment: 1 } } }),
      ...(dto.r ? [this.prisma.campaignRecipient.updateMany({ where: { token: dto.r, tenantId: t.id, convertedAt: null }, data: { convertedAt: new Date(), clickedAt: new Date() } })] : []),
    ]);
    await this.scoring.scoreLead(t.id, lead.id).catch(() => null);
    return { ok: true };
  }

  async trackOpen(token: string) {
    await this.prisma.campaignRecipient.updateMany({ where: { token, openedAt: null }, data: { openedAt: new Date() } }).catch(() => null);
  }

  async unsubscribe(token: string) {
    const r = await this.prisma.campaignRecipient.findUnique({ where: { token } });
    if (!r) throw new NotFoundException('Not found');
    const contact = await this.prisma.contact.findFirst({ where: { id: r.contactId, tenantId: r.tenantId } });
    if (contact) {
      const custom = ((contact.customFields as Record<string, unknown>) ?? {});
      await this.prisma.contact.update({ where: { id: contact.id }, data: { customFields: { ...custom, unsubscribed: true } } });
    }
    return `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;max-width:480px;margin:80px auto"><h2>${escapeHtml('You have been unsubscribed')}</h2><p>You will not receive further marketing messages.</p></body>`;
  }
}
