import { BadRequestException } from '@nestjs/common';
import { allMatch, getPath, matches, render, validateDefinition } from '../src/workflows/workflow.engine';

const uuid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('workflow engine', () => {
  describe('getPath', () => {
    const data = { a: { b: 1 }, name: 'x', list: [1] };
    it('reads nested values', () => {
      expect(getPath(data, 'a.b')).toBe(1);
      expect(getPath(data, 'name')).toBe('x');
      expect(getPath(data, 'a.missing')).toBeUndefined();
    });
    it('cannot reach into prototypes', () => {
      expect(getPath(data, '__proto__')).toBeUndefined();
      expect(getPath(data, 'constructor.name')).toBeUndefined();
      expect(getPath(data, 'a.constructor')).toBeUndefined();
      expect(getPath(data, 'toString')).toBeUndefined();
    });
  });

  describe('conditions', () => {
    const d = { priority: 'Urgent', amount: 1500, company: 'Acme Ltd', toStage: 'Closed Won' };
    it.each([
      [{ field: 'priority', op: 'eq', value: 'urgent' }, true],
      [{ field: 'priority', op: 'neq', value: 'urgent' }, false],
      [{ field: 'amount', op: 'gt', value: 1000 }, true],
      [{ field: 'amount', op: 'gt', value: '1500' }, false],
      [{ field: 'amount', op: 'gte', value: '1500' }, true],
      [{ field: 'amount', op: 'lt', value: 2000 }, true],
      [{ field: 'amount', op: 'lte', value: 1000 }, false],
      [{ field: 'company', op: 'contains', value: 'acme' }, true],
      [{ field: 'toStage', op: 'in', value: ['Closed Won', 'Closed Lost'] }, true],
      [{ field: 'toStage', op: 'in', value: ['Proposal'] }, false],
      [{ field: 'company', op: 'exists' }, true],
      [{ field: 'nothing', op: 'exists' }, false],
      [{ field: 'amount', op: 'gt', value: 'abc' }, false],
    ])('%j -> %s', (c, expected) => expect(matches(c as any, d)).toBe(expected));

    it('requires every condition to match, and an empty list always matches', () => {
      expect(allMatch([{ field: 'priority', op: 'eq', value: 'urgent' }, { field: 'amount', op: 'gt', value: 1000 }], d)).toBe(true);
      expect(allMatch([{ field: 'priority', op: 'eq', value: 'urgent' }, { field: 'amount', op: 'gt', value: 9999 }], d)).toBe(false);
      expect(allMatch([], d)).toBe(true);
    });
  });

  describe('render', () => {
    it('fills placeholders, blanks missing ones, and never evaluates anything', () => {
      expect(render('Call {{firstName}} at {{ company }}', { firstName: 'Ada', company: 'Acme' })).toBe('Call Ada at Acme');
      expect(render('Hi {{nope}}!', {})).toBe('Hi !');
      expect(render('{{__proto__}} {{constructor.name}}', {})).toBe(' ');
      expect(render('{{a}}', { a: { x: 1 } })).toBe('{"x":1}');
      expect(render('<b>{{a}}</b>', { a: '<script>' })).toBe('<b><script></b>'); // plain text; consumers escape
    });
  });

  describe('validateDefinition', () => {
    const ok = { trigger: 'lead.created', conditions: [{ field: 'leadSource', op: 'eq', value: 'referral' }], actions: [{ type: 'create_task', title: 'Call {{firstName}}', dueInDays: 1 }] };

    it('accepts and normalises a good definition', () => {
      const def = validateDefinition(ok);
      expect(def.actions[0]).toMatchObject({ type: 'create_task', priority: 'medium', dueInDays: 1 });
      expect(validateDefinition({ trigger: 'ticket.created', actions: [{ type: 'notify', title: 'T', message: 'M' }] }).actions[0]).toMatchObject({ userId: 'admins' });
    });

    it.each([
      ['unknown trigger', { ...ok, trigger: 'nope' }],
      ['no actions', { ...ok, actions: [] }],
      ['too many actions', { ...ok, actions: Array(6).fill({ type: 'notify', title: 'a', message: 'b' }) }],
      ['unknown action', { ...ok, actions: [{ type: 'run_script' }] }],
      ['unknown operator', { ...ok, conditions: [{ field: 'a', op: 'matches', value: 'x' }] }],
      ['condition without a value', { ...ok, conditions: [{ field: 'a', op: 'eq' }] }],
      ['prototype path', { ...ok, conditions: [{ field: '__proto__.x', op: 'exists' }] }],
      ['bad path', { ...ok, conditions: [{ field: 'a b', op: 'exists' }] }],
      ['too many conditions', { ...ok, conditions: Array(11).fill({ field: 'a', op: 'exists' }) }],
      ['task without a title', { ...ok, actions: [{ type: 'create_task' }] }],
      ['task due far away', { ...ok, actions: [{ type: 'create_task', title: 'x', dueInDays: 9999 }] }],
      ['task assigned to junk', { ...ok, actions: [{ type: 'create_task', title: 'x', assignTo: 'someone' }] }],
      ['notify a junk user', { ...ok, actions: [{ type: 'notify', title: 'x', message: 'y', userId: 'bob' }] }],
      ['update a field on a trigger without a record type', { trigger: 'quote.accepted', actions: [{ type: 'update_field', field: 'status', value: 'x' }] }],
      ['update a field that is not allowed', { trigger: 'lead.created', actions: [{ type: 'update_field', field: 'email', value: 'x@y.z' }] }],
      ['update a field to a bad value', { trigger: 'lead.created', actions: [{ type: 'update_field', field: 'status', value: 'cooked' }] }],
      ['assign to a non-user', { trigger: 'ticket.created', actions: [{ type: 'update_field', field: 'assignedTo', value: 'bob' }] }],
    ])('rejects %s', (_n, def) => expect(() => validateDefinition(def as any)).toThrow(BadRequestException));

    it('allows the supported field updates', () => {
      expect(() => validateDefinition({ trigger: 'lead.created', actions: [{ type: 'update_field', field: 'status', value: 'qualified' }] })).not.toThrow();
      expect(() => validateDefinition({ trigger: 'ticket.created', actions: [{ type: 'update_field', field: 'priority', value: 'urgent' }, { type: 'update_field', field: 'assignedTo', value: uuid }] })).not.toThrow();
    });
  });
});
