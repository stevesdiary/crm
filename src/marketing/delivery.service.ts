import { Injectable } from '@nestjs/common';
import { EmailService } from '../email/email.service';
import { isOutboundDryRun } from '../common/utils';

export interface DeliveryResult { ok: boolean; error?: string }

/**
 * Channel delivery. Email goes through the configured SMTP account.
 * SMS has no gateway wired in yet and reports that honestly instead of pretending to send.
 * Set OUTBOUND_DRY_RUN=true to simulate successful delivery in development.
 */
@Injectable()
export class DeliveryService {
  constructor(private readonly email: EmailService) {}

  get dryRun() { return isOutboundDryRun(); }

  async deliver(channel: 'email' | 'sms', to: string, subject: string, html: string): Promise<DeliveryResult> {
    if (this.dryRun) return { ok: true };
    if (channel === 'sms') return { ok: false, error: 'No SMS provider is connected' };
    if (!this.email.isConfigured()) return { ok: false, error: 'SMTP is not configured' };
    try {
      await this.email.sendMail(to, subject, html);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: ((e as Error).message || 'Delivery failed').slice(0, 200) };
    }
  }
}
