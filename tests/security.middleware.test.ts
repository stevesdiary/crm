import { BadRequestException } from '@nestjs/common';
import { Request, Response } from 'express';
import { containsScriptInjection, SecurityMiddleware } from '../src/common/middleware/security.middleware';

describe('SecurityMiddleware', () => {
  const mw = new SecurityMiddleware();
  const run = (body: unknown, query: unknown = {}) => {
    const res = { setHeader: jest.fn() } as unknown as Response;
    const next = jest.fn();
    mw.use({ body, query } as Request, res, next);
    return { res, next };
  };

  describe('rejects script injection', () => {
    it.each([
      ['script tag', '<script>alert(1)</script>John'],
      ['spaced script tag', '< script src=x>'],
      ['closing tag only', 'x</script >'],
      ['javascript: URL', 'javascript:alert(1)'],
      ['inline handler in a tag', '<img src=x onerror=alert(1)>'],
    ])('%s', (_name, payload) => {
      expect(() => run({ name: payload })).toThrow(BadRequestException);
    });

    it('looks inside nested objects, arrays and the query string', () => {
      expect(() => run({ a: { b: [{ c: '<script>x</script>' }] } })).toThrow(BadRequestException);
      expect(() => run({}, { q: 'javascript:alert(1)' })).toThrow(BadRequestException);
    });
  });

  describe('accepts ordinary text that only looks suspicious', () => {
    it.each([
      'Please update my account; thanks',
      'select the option, then create a new one -- see notes',
      "O'Brien and Sons",
      'Condition = met, location = Lagos, Python = great',
      'Delete the draft or archive it',
      '5 < 6 and 7 > 3',
    ])('%s', (text) => {
      const { next } = run({ notes: text });
      expect(next).toHaveBeenCalled();
    });
  });

  it('sets baseline security headers', () => {
    const { res } = run({ ok: true });
    expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(res.setHeader).toHaveBeenCalledWith('X-Frame-Options', 'DENY');
  });

  it('handles missing bodies and cyclic-depth input without crashing', () => {
    expect(containsScriptInjection(undefined)).toBe(false);
    expect(containsScriptInjection(null)).toBe(false);
    let deep: Record<string, unknown> = { v: 'x' };
    for (let i = 0; i < 50; i++) deep = { next: deep };
    expect(containsScriptInjection(deep)).toBe(false);
  });
});
