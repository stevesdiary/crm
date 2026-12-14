import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { hashPassword, verifyPassword } from '../common/password';
import { publicUser } from '../common/user.util';
import { decryptJson, encryptJson } from '../integrations/crypto.util';

const ISSUER = 'CRM';
const MAX_2FA_FAILURES = 5;
const FAILURE_WINDOW_SECONDS = 15 * 60;
const RECOVERY_CODE_COUNT = 10;

@Injectable()
export class SecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwt: JwtService,
  ) {}

  private totp(secretBase32: string, label: string) {
    return new OTPAuth.TOTP({ issuer: ISSUER, label, algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secretBase32) });
  }

  private async user(userId: string, tenantId: string) {
    const u = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!u) throw new UnauthorizedException();
    return u;
  }

  private session(user: { id: string; email: string; tenantId: string }) {
    return this.jwt.sign({ email: user.email, sub: user.id, tenantId: user.tenantId });
  }

  async overview(userId: string, tenantId: string) {
    const u = await this.user(userId, tenantId);
    const codes = Array.isArray(u.recoveryCodes) ? u.recoveryCodes.length : 0;
    return { totpEnabled: u.totpEnabled, recoveryCodesLeft: u.totpEnabled ? codes : 0, passwordChangedAt: u.passwordChangedAt };
  }

  // ---- password ----------------------------------------------------------

  async changePassword(userId: string, tenantId: string, current: string, next: string) {
    if (current === next) throw new BadRequestException('Choose a password different from the current one');
    const u = await this.user(userId, tenantId);
    const { valid } = await verifyPassword(u.password, current);
    if (!valid) throw new ForbiddenException('Current password is incorrect');
    const updated = await this.prisma.user.update({
      where: { id: u.id },
      data: { password: await hashPassword(next), passwordChangedAt: new Date() },
    });
    // Every other session signed in before now is rejected; hand this one a fresh token
    return { access_token: this.session(updated), user: publicUser(updated) };
  }

  // ---- two-factor setup ---------------------------------------------------

  async beginSetup(userId: string, tenantId: string) {
    const u = await this.user(userId, tenantId);
    if (u.totpEnabled) throw new ConflictException('Two-factor authentication is already on');
    const secret = new OTPAuth.Secret({ size: 20 });
    await this.prisma.user.update({ where: { id: u.id }, data: { totpSecret: encryptJson({ s: secret.base32 }) } });
    const url = this.totp(secret.base32, u.email).toString();
    return { secret: secret.base32, otpauthUrl: url };
  }

  async enable(userId: string, tenantId: string, code: string) {
    const u = await this.user(userId, tenantId);
    if (u.totpEnabled) throw new ConflictException('Two-factor authentication is already on');
    if (!u.totpSecret) throw new BadRequestException('Start setup first');
    await this.throttle(u.id);
    const { s } = decryptJson<{ s: string }>(u.totpSecret);
    if (!(await this.checkTotp(u.id, s, u.email, code))) throw new BadRequestException('That code is not valid');
    await this.clearFailures(u.id);

    const plain = Array.from({ length: RECOVERY_CODE_COUNT }, () => this.newRecoveryCode());
    const hashes = await Promise.all(plain.map((c) => hashPassword(c)));
    await this.prisma.user.update({ where: { id: u.id }, data: { totpEnabled: true, recoveryCodes: hashes } });
    return { recoveryCodes: plain }; // shown once, only hashes are stored
  }

  async disable(userId: string, tenantId: string, password: string, code: string) {
    const u = await this.user(userId, tenantId);
    if (!u.totpEnabled) throw new BadRequestException('Two-factor authentication is not on');
    const { valid } = await verifyPassword(u.password, password);
    if (!valid) throw new ForbiddenException('Password is incorrect');
    await this.verifySecondFactor(u, code);
    await this.prisma.user.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecret: null, recoveryCodes: Prisma.DbNull } });
    return { totpEnabled: false };
  }

  // ---- sign-in second step ------------------------------------------------

  async completeLogin(challengeToken: string, code: string) {
    let payload: { sub?: string; purpose?: string };
    try {
      payload = await this.jwt.verifyAsync(challengeToken);
    } catch {
      throw new UnauthorizedException('Sign-in expired, start again');
    }
    if (payload.purpose !== '2fa' || !payload.sub) throw new UnauthorizedException('Sign-in expired, start again');
    const u = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!u || u.status !== 'active' || !u.totpEnabled) throw new UnauthorizedException('Sign-in expired, start again');
    await this.verifySecondFactor(u, code);
    return { access_token: this.session(u), user: publicUser(u), tenantId: u.tenantId };
  }

  // ---- helpers -------------------------------------------------------------

  private async throttle(userId: string) {
    if ((await this.redis.getCount(`2fa:fail:${userId}`)) >= MAX_2FA_FAILURES) {
      throw new HttpException('Too many incorrect codes. Try again in 15 minutes.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }
  private clearFailures(userId: string) {
    return this.redis.del(`2fa:fail:${userId}`);
  }

  /** Accepts an authenticator code or a one-time recovery code. */
  private async verifySecondFactor(u: { id: string; email: string; totpSecret: string | null; recoveryCodes: unknown }, code: string) {
    await this.throttle(u.id);
    const clean = String(code).trim();
    let ok = false;
    if (/^\d{6}$/.test(clean) && u.totpSecret) {
      const { s } = decryptJson<{ s: string }>(u.totpSecret);
      ok = await this.checkTotp(u.id, s, u.email, clean);
    } else if (clean.length >= 8) {
      ok = await this.useRecoveryCode(u.id, u.recoveryCodes, clean.toLowerCase());
    }
    if (!ok) {
      await this.redis.incrWithExpire(`2fa:fail:${u.id}`, FAILURE_WINDOW_SECONDS);
      throw new UnauthorizedException('That code is not valid');
    }
    await this.clearFailures(u.id);
  }

  /** Valid for the current 30s step or one either side; each step can be used once. */
  private async checkTotp(userId: string, secretBase32: string, email: string, token: string): Promise<boolean> {
    if (!/^\d{6}$/.test(token)) return false;
    const totp = this.totp(secretBase32, email);
    const delta = totp.validate({ token, window: 1 });
    if (delta === null) return false;
    const step = totp.counter() + delta;
    return this.redis.setOnce(`2fa:used:${userId}:${step}`, 120);
  }

  private async useRecoveryCode(userId: string, stored: unknown, code: string): Promise<boolean> {
    const hashes = Array.isArray(stored) ? (stored as string[]) : [];
    for (let i = 0; i < hashes.length; i++) {
      const { valid } = await verifyPassword(hashes[i], code);
      if (valid) {
        const rest = hashes.filter((_, j) => j !== i);
        const res = await this.prisma.user.updateMany({ where: { id: userId, totpEnabled: true }, data: { recoveryCodes: rest } });
        return res.count === 1;
      }
    }
    return false;
  }

  private newRecoveryCode(): string {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alike characters
    const bytes = randomBytes(10);
    const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  }
}
