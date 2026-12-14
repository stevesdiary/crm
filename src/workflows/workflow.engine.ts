import { BadRequestException } from '@nestjs/common';
import { EVENT_NAMES } from '../events/events.service';

/**
 * Pure rules for workflows: validating a definition, matching conditions against
 * an event's data and filling {{templates}}. No I/O here, so it is easy to test.
 */

export const CONDITION_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'in', 'exists'] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export interface Condition { field: string; op: ConditionOp; value?: unknown }

export const ACTION_TYPES = ['create_task', 'notify', 'update_field'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
export interface Action { type: ActionType; [k: string]: unknown }

/** Which record an event is about, and which fields an automation may change on it. */
export const UPDATABLE: Record<string, Record<string, string[] | 'user'>> = {
  lead: { status: ['new', 'contacted', 'qualified', 'unqualified', 'lost'], assignedTo: 'user' },
  ticket: { priority: ['low', 'medium', 'high', 'urgent'], status: ['open', 'pending', 'resolved', 'closed'], assignedTo: 'user' },
};

export const MAX_ACTIONS = 5;
export const MAX_CONDITIONS = 10;

const PATH = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

export function getPath(data: unknown, path: string): unknown {
  let cur: any = data;
  for (const seg of path.split('.')) {
    if (FORBIDDEN.has(seg) || cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

const asNumber = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

export function matches(c: Condition, data: unknown): boolean {
  const actual = getPath(data, c.field);
  switch (c.op) {
    case 'exists': return actual !== undefined && actual !== null && actual !== '';
    case 'eq': return String(actual ?? '').toLowerCase() === String(c.value ?? '').toLowerCase();
    case 'neq': return String(actual ?? '').toLowerCase() !== String(c.value ?? '').toLowerCase();
    case 'contains': return String(actual ?? '').toLowerCase().includes(String(c.value ?? '').toLowerCase());
    case 'in': return Array.isArray(c.value) && c.value.some((v) => String(v).toLowerCase() === String(actual ?? '').toLowerCase());
    case 'gt': return asNumber(actual) > asNumber(c.value);
    case 'gte': return asNumber(actual) >= asNumber(c.value);
    case 'lt': return asNumber(actual) < asNumber(c.value);
    case 'lte': return asNumber(actual) <= asNumber(c.value);
    default: return false;
  }
}

export const allMatch = (conditions: Condition[], data: unknown) => conditions.every((c) => matches(c, data));

/** {{path.to.value}} → text; missing values become empty. Output is plain text (never HTML). */
export function render(template: string, data: unknown): string {
  return template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\}\}/g, (_m, path) => {
    const v = getPath(data, path);
    return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  });
}

const bad = (msg: string) => new BadRequestException(msg);
const text = (v: unknown, name: string, max: number, required = true) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${name} is required`);
    return undefined;
  }
  if (typeof v !== 'string' || v.length > max) throw bad(`${name} must be text up to ${max} characters`);
  return v;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function entityOf(trigger: string): string {
  return trigger.split('.')[0];
}

export function validateDefinition(input: { trigger?: unknown; conditions?: unknown; actions?: unknown }): { trigger: string; conditions: Condition[]; actions: Action[] } {
  const trigger = String(input.trigger ?? '');
  if (!EVENT_NAMES.includes(trigger)) throw bad('Choose a valid trigger');

  const rawConditions = input.conditions ?? [];
  if (!Array.isArray(rawConditions) || rawConditions.length > MAX_CONDITIONS) throw bad(`Use up to ${MAX_CONDITIONS} conditions`);
  const conditions: Condition[] = rawConditions.map((c: any) => {
    if (!c || typeof c.field !== 'string' || !PATH.test(c.field) || c.field.split('.').some((s: string) => FORBIDDEN.has(s))) throw bad('Each condition needs a valid field');
    if (!CONDITION_OPS.includes(c.op)) throw bad(`Unknown condition "${c.op}"`);
    if (c.op !== 'exists' && (c.value === undefined || c.value === null || c.value === '')) throw bad(`Condition on ${c.field} needs a value`);
    if (c.op === 'in' && (!Array.isArray(c.value) || c.value.length > 50)) throw bad('"in" needs a list of values');
    if (typeof c.value === 'string' && c.value.length > 200) throw bad('Condition values are limited to 200 characters');
    return { field: c.field, op: c.op, ...(c.op === 'exists' ? {} : { value: c.value }) };
  });

  const rawActions = input.actions;
  if (!Array.isArray(rawActions) || rawActions.length < 1 || rawActions.length > MAX_ACTIONS) throw bad(`Add between 1 and ${MAX_ACTIONS} actions`);
  const actions: Action[] = rawActions.map((a: any) => {
    switch (a?.type) {
      case 'create_task': {
        const days = a.dueInDays === undefined || a.dueInDays === '' ? undefined : Number(a.dueInDays);
        if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > 365)) throw bad('Due in days must be between 0 and 365');
        if (a.priority !== undefined && !['low', 'medium', 'high'].includes(a.priority)) throw bad('Task priority must be low, medium or high');
        if (a.assignTo !== undefined && a.assignTo !== 'record_owner' && !(typeof a.assignTo === 'string' && UUID.test(a.assignTo))) throw bad('Assign to the record owner or a specific user');
        return { type: 'create_task', title: text(a.title, 'Task title', 200), description: text(a.description, 'Task description', 2000, false), priority: a.priority ?? 'medium', dueInDays: days, assignTo: a.assignTo };
      }
      case 'notify': {
        if (a.userId !== undefined && a.userId !== 'admins' && !(typeof a.userId === 'string' && UUID.test(a.userId))) throw bad('Notify all admins or one specific user');
        return { type: 'notify', title: text(a.title, 'Notification title', 120), message: text(a.message, 'Notification message', 1000), userId: a.userId ?? 'admins' };
      }
      case 'update_field': {
        const entity = entityOf(trigger);
        const fields = UPDATABLE[entity];
        if (!fields) throw bad(`"Update a field" is not available for ${trigger}`);
        const allowed = fields[a.field];
        if (!allowed) throw bad(`You can update: ${Object.keys(fields).join(', ')}`);
        if (allowed === 'user') {
          if (typeof a.value !== 'string' || !UUID.test(a.value)) throw bad(`${a.field} must be a user`);
        } else if (!allowed.includes(a.value)) throw bad(`${a.field} must be one of: ${allowed.join(', ')}`);
        return { type: 'update_field', entity, field: a.field, value: a.value };
      }
      default:
        throw bad(`Unknown action "${a?.type}"`);
    }
  });
  return { trigger, conditions, actions };
}
