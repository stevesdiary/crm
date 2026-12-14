import { Injectable, Logger } from '@nestjs/common';

/** Domain events other features can react to (webhooks, workflows). */
export const EVENT_CATALOG = [
  { event: 'contact.created', label: 'Contact created' },
  { event: 'lead.created', label: 'Lead created' },
  { event: 'lead.converted', label: 'Lead converted to a contact' },
  { event: 'opportunity.stage_changed', label: 'Deal moved to another stage' },
  { event: 'quote.accepted', label: 'Quote accepted' },
  { event: 'ticket.created', label: 'Ticket created' },
  { event: 'ticket.resolved', label: 'Ticket resolved' },
] as const;

export type DomainEventName = (typeof EVENT_CATALOG)[number]['event'];
export const EVENT_NAMES: string[] = EVENT_CATALOG.map((e) => e.event);

export type EventListener = (tenantId: string, event: DomainEventName, payload: Record<string, unknown>) => Promise<void>;

/**
 * Tiny in-process event bus. `emit` returns immediately; listeners run in the
 * background and a failing listener can never break the request that raised the
 * event. (A durable queue would be the next step for guaranteed delivery.)
 */
@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);
  private readonly listeners: EventListener[] = [];

  on(listener: EventListener) {
    this.listeners.push(listener);
  }

  emit(tenantId: string, event: DomainEventName, payload: Record<string, unknown>): void {
    for (const l of this.listeners) {
      setImmediate(() => {
        l(tenantId, event, payload).catch((e) => this.logger.error(`Listener failed for ${event}: ${e instanceof Error ? e.message : e}`));
      });
    }
  }
}
