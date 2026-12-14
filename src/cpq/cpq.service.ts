import { EventsService } from '../events/events.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PipelineService } from '../pipeline/pipeline.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { createWithNumber, escapeHtml, num, round2 } from '../common/utils';
import { CreateQuoteDto, QuoteItemDto, UpdateQuoteDto } from './cpq.dto';

@Injectable()
export class CpqService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: PipelineService,
    private readonly integrations: IntegrationsService,
    private readonly events: EventsService,
  ) {}

  // ---------------------------------------------------------------- pricing

  /** Server-side price calculation. The client never supplies totals. */
  private async priceItems(tenantId: string, items: QuoteItemDto[], taxRate: number) {
    const productIds = [...new Set(items.map((i) => i.productId).filter(Boolean))] as string[];
    const products = productIds.length
      ? await this.prisma.product.findMany({ where: { id: { in: productIds }, tenantId } })
      : [];
    if (products.length !== productIds.length) throw new BadRequestException('One or more products do not exist');
    const byId = new Map(products.map((p) => [p.id, p]));

    let subtotal = 0;
    let discountTotal = 0;
    const lines = items.map((i, position) => {
      const product = i.productId ? byId.get(i.productId) : undefined;
      const unitPrice = i.unitPrice ?? (product?.price !== null && product?.price !== undefined ? num(product.price) : undefined);
      if (unitPrice === undefined) throw new BadRequestException(`Line ${position + 1}: a unit price is required`);
      const description = i.description?.trim() || product?.name;
      if (!description) throw new BadRequestException(`Line ${position + 1}: a description or product is required`);
      const gross = i.quantity * unitPrice;
      const discount = gross * ((i.discountPct ?? 0) / 100);
      subtotal += gross;
      discountTotal += discount;
      return {
        productId: i.productId ?? null, description, quantity: i.quantity,
        unitPrice: round2(unitPrice), discountPct: i.discountPct ?? 0,
        lineTotal: round2(gross - discount), position,
      };
    });
    const net = subtotal - discountTotal;
    const taxTotal = net * (taxRate / 100);
    return {
      lines,
      subtotal: round2(subtotal), discountTotal: round2(discountTotal),
      taxTotal: round2(taxTotal), total: round2(net + taxTotal),
    };
  }

  private async assertLinks(tenantId: string, dto: { opportunityId?: string; contactId?: string }) {
    if (dto.opportunityId && !(await this.prisma.opportunity.count({ where: { id: dto.opportunityId, tenantId } }))) throw new BadRequestException('Unknown opportunity');
    if (dto.contactId && !(await this.prisma.contact.count({ where: { id: dto.contactId, tenantId } }))) throw new BadRequestException('Unknown contact');
  }

  // ----------------------------------------------------------------- quotes

  async createQuote(tenantId: string, userId: string, dto: CreateQuoteDto) {
    await this.assertLinks(tenantId, dto);
    const taxRate = dto.taxRate ?? 0;
    const priced = await this.priceItems(tenantId, dto.items, taxRate);
    return createWithNumber('Q', () => this.prisma.quote.count({ where: { tenantId } }), (number) =>
      this.prisma.quote.create({
        data: {
          tenantId, number, name: dto.name, createdBy: userId,
          opportunityId: dto.opportunityId, contactId: dto.contactId,
          currency: (dto.currency ?? 'USD').toUpperCase(), taxRate,
          validUntil: dto.validUntil ? new Date(dto.validUntil) : undefined,
          terms: dto.terms, notes: dto.notes,
          subtotal: priced.subtotal, discountTotal: priced.discountTotal, taxTotal: priced.taxTotal, total: priced.total,
          items: { create: priced.lines.map((l) => ({ ...l, tenantId })) },
        },
        include: { items: { orderBy: { position: 'asc' } } },
      }),
    );
  }

  /** "Generate quotes directly from deals": seeds a draft from the opportunity. */
  async fromOpportunity(tenantId: string, userId: string, opportunityId: string) {
    const opp = await this.prisma.opportunity.findFirst({ where: { id: opportunityId, tenantId } });
    if (!opp) throw new NotFoundException('Opportunity not found');
    return this.createQuote(tenantId, userId, {
      name: `Quote for ${opp.name}`, opportunityId: opp.id, contactId: opp.contactId ?? undefined,
      validUntil: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      items: [{ description: opp.name, quantity: 1, unitPrice: num(opp.amount) }],
    });
  }

  async listQuotes(tenantId: string, status?: string, opportunityId?: string) {
    // lazily expire quotes past their validity date
    await this.prisma.quote.updateMany({
      where: { tenantId, status: { in: ['draft', 'sent'] }, validUntil: { lt: new Date() } },
      data: { status: 'expired' },
    });
    return this.prisma.quote.findMany({
      where: { tenantId, ...(status ? { status } : {}), ...(opportunityId ? { opportunityId } : {}) },
      orderBy: { createdAt: 'desc' }, take: 500,
    });
  }

  async getQuote(tenantId: string, id: string) {
    const q = await this.prisma.quote.findFirst({
      where: { id, tenantId }, include: { items: { orderBy: { position: 'asc' } }, orders: true },
    });
    if (!q) throw new NotFoundException('Quote not found');
    return q;
  }

  async updateQuote(tenantId: string, id: string, dto: UpdateQuoteDto) {
    const quote = await this.getQuote(tenantId, id);
    if (quote.status !== 'draft') throw new ConflictException('Only draft quotes can be edited');
    if (dto.contactId) await this.assertLinks(tenantId, { contactId: dto.contactId });

    const taxRate = dto.taxRate ?? num(quote.taxRate);
    const items: QuoteItemDto[] = dto.items ?? quote.items.map((i) => ({
      productId: i.productId ?? undefined, description: i.description, quantity: i.quantity,
      unitPrice: num(i.unitPrice), discountPct: num(i.discountPct),
    }));
    const priced = await this.priceItems(tenantId, items, taxRate);

    return this.prisma.$transaction(async (tx) => {
      if (dto.items) {
        await tx.quoteLineItem.deleteMany({ where: { quoteId: id } });
        await tx.quoteLineItem.createMany({ data: priced.lines.map((l) => ({ ...l, quoteId: id, tenantId })) });
      }
      return tx.quote.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name } : {}), ...(dto.contactId ? { contactId: dto.contactId } : {}),
          ...(dto.validUntil ? { validUntil: new Date(dto.validUntil) } : {}),
          ...(dto.terms !== undefined ? { terms: dto.terms } : {}), ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          taxRate, subtotal: priced.subtotal, discountTotal: priced.discountTotal, taxTotal: priced.taxTotal, total: priced.total,
        },
        include: { items: { orderBy: { position: 'asc' } } },
      });
    });
  }

  async send(tenantId: string, id: string) {
    const q = await this.getQuote(tenantId, id);
    if (!['draft', 'sent'].includes(q.status)) throw new ConflictException(`A ${q.status} quote cannot be sent`);
    return this.prisma.quote.update({ where: { id }, data: { status: 'sent', sentAt: new Date() } });
  }

  async reject(tenantId: string, id: string) {
    const q = await this.getQuote(tenantId, id);
    if (!['draft', 'sent'].includes(q.status)) throw new ConflictException(`A ${q.status} quote cannot be rejected`);
    return this.prisma.quote.update({ where: { id }, data: { status: 'rejected' } });
  }

  /** Accepting a quote creates the order and closes the linked deal as won. */
  async accept(tenantId: string, userId: string, id: string) {
    const q = await this.getQuote(tenantId, id);
    if (q.status === 'accepted') return { quote: q, order: q.orders[0] ?? null };
    if (!['draft', 'sent'].includes(q.status)) throw new ConflictException(`A ${q.status} quote cannot be accepted`);
    if (q.validUntil && q.validUntil < new Date()) throw new ConflictException('This quote has expired');

    const updated = await this.prisma.quote.update({ where: { id }, data: { status: 'accepted', acceptedAt: new Date() } });
    const order = await this.createOrderFromQuote(tenantId, { ...q, status: 'accepted' });
    if (q.opportunityId) await this.pipeline.markWon(tenantId, userId, q.opportunityId).catch(() => null);
    void this.integrations.notify(tenantId, `Quote ${q.number} accepted (${q.currency} ${num(q.total).toFixed(2)}). Order ${order.number} created.`);
    this.events.emit(tenantId, 'quote.accepted', {
      id: q.id, number: q.number, total: num(q.total), currency: q.currency,
      contactId: q.contactId, opportunityId: q.opportunityId, orderNumber: order.number,
    });
    return { quote: updated, order };
  }

  async createOrderFromQuote(tenantId: string, quote: Awaited<ReturnType<CpqService['getQuote']>>) {
    const existing = await this.prisma.order.findFirst({ where: { tenantId, quoteId: quote.id } });
    if (existing) return existing;
    return createWithNumber('SO', () => this.prisma.order.count({ where: { tenantId } }), (number) =>
      this.prisma.order.create({
        data: {
          tenantId, number, quoteId: quote.id, opportunityId: quote.opportunityId, contactId: quote.contactId,
          currency: quote.currency, total: quote.total,
          items: quote.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: num(i.unitPrice), discountPct: num(i.discountPct), lineTotal: num(i.lineTotal), productId: i.productId })) as Prisma.InputJsonValue,
        },
      }),
    );
  }

  async orderFromQuote(tenantId: string, quoteId: string) {
    const q = await this.getQuote(tenantId, quoteId);
    if (q.status !== 'accepted') throw new ConflictException('Only accepted quotes can be converted to an order');
    return this.createOrderFromQuote(tenantId, q);
  }

  // ----------------------------------------------------------------- orders

  listOrders(tenantId: string, status?: string) {
    return this.prisma.order.findMany({ where: { tenantId, ...(status ? { status } : {}) }, orderBy: { createdAt: 'desc' }, take: 500 });
  }

  async getOrder(tenantId: string, id: string) {
    const o = await this.prisma.order.findFirst({ where: { id, tenantId } });
    if (!o) throw new NotFoundException('Order not found');
    return o;
  }

  async setOrderStatus(tenantId: string, id: string, status: string) {
    const o = await this.getOrder(tenantId, id);
    if (['fulfilled', 'cancelled'].includes(o.status)) throw new ConflictException(`A ${o.status} order cannot change status`);
    return this.prisma.order.update({ where: { id }, data: { status, fulfilledAt: status === 'fulfilled' ? new Date() : null } });
  }

  // --------------------------------------------------------------- proposal

  /** Printable proposal. Every interpolated value is HTML-escaped; render it in a sandboxed iframe. */
  async proposalHtml(tenantId: string, id: string) {
    const q = await this.getQuote(tenantId, id);
    const [tenant, contact] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      q.contactId ? this.prisma.contact.findFirst({ where: { id: q.contactId, tenantId } }) : null,
    ]);
    const money = (n: unknown) => `${escapeHtml(q.currency)} ${num(n).toFixed(2)}`;
    const rows = q.items.map((i) => `<tr><td>${escapeHtml(i.description)}</td><td class="r">${i.quantity}</td><td class="r">${money(i.unitPrice)}</td><td class="r">${num(i.discountPct)}%</td><td class="r">${money(i.lineTotal)}</td></tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(q.number)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:800px;margin:32px auto;color:#1f2937}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:24px}
th,td{padding:8px;border-bottom:1px solid #e5e7eb;text-align:left}.r{text-align:right}.tot td{border:0;font-weight:600}.muted{color:#6b7280}@media print{body{margin:0}}</style></head><body>
<p class="muted">${escapeHtml(tenant?.name ?? '')}</p><h1>Proposal ${escapeHtml(q.number)}</h1><h2>${escapeHtml(q.name)}</h2>
<p class="muted">Prepared for ${escapeHtml(contact ? `${contact.firstName} ${contact.lastName}` : 'you')}${q.validUntil ? ` &middot; valid until ${escapeHtml(q.validUntil.toISOString().slice(0, 10))}` : ''}</p>
<table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Discount</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr class="tot"><td colspan="4" class="r">Subtotal</td><td class="r">${money(q.subtotal)}</td></tr>
<tr class="tot"><td colspan="4" class="r">Discounts</td><td class="r">-${money(q.discountTotal)}</td></tr>
<tr class="tot"><td colspan="4" class="r">Tax (${num(q.taxRate)}%)</td><td class="r">${money(q.taxTotal)}</td></tr>
<tr class="tot"><td colspan="4" class="r">Total</td><td class="r">${money(q.total)}</td></tr></tfoot></table>
${q.terms ? `<h3>Terms</h3><p>${escapeHtml(q.terms).replace(/\n/g, '<br>')}</p>` : ''}${q.notes ? `<h3>Notes</h3><p>${escapeHtml(q.notes).replace(/\n/g, '<br>')}</p>` : ''}</body></html>`;
    return { html };
  }
}
