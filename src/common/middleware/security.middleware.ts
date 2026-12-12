import { Injectable, NestMiddleware, BadRequestException } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

/**
 * Defence in depth for every route: baseline headers plus a check that rejects
 * obvious script injection in the request body and query string.
 *
 * What it deliberately does NOT do is pattern-match "SQL injection". All queries
 * go through Prisma, which sends values as bound parameters, so there is nothing
 * to inject into; keyword and punctuation filters only rejected legitimate text
 * such as "please update my account; thanks". Output escaping (React, escapeHtml)
 * is the real XSS defence; this check just stops script payloads being stored.
 */
const SCRIPT_PATTERNS: RegExp[] = [
  /<\s*script\b/i, // <script ...>
  /<\s*\/\s*script\s*>/i, // </script>
  /\bjavascript\s*:/i, // javascript: URLs
  /<[^>]*\son[a-z]+\s*=/i, // inline handlers inside a tag: <img onerror=...>
];

export function containsScriptInjection(value: unknown, depth = 0): boolean {
  if (depth > 10) return false;
  if (typeof value === 'string') return SCRIPT_PATTERNS.some((p) => p.test(value));
  if (Array.isArray(value)) return value.some((v) => containsScriptInjection(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.values(value).some((v) => containsScriptInjection(v, depth + 1));
  }
  return false;
}

@Injectable()
export class SecurityMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    if (containsScriptInjection(req.body) || containsScriptInjection(req.query)) {
      throw new BadRequestException('Invalid input detected');
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');

    next();
  }
}
