import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { hashPassword } from '../common/password';
import { publicUser } from '../common/user.util';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export type OAuthProvider = 'google' | 'microsoft';
export const OAUTH_PROVIDERS: OAuthProvider[] = ['google', 'microsoft'];

interface VerifiedIdentity {
  provider: OAuthProvider;
  subject: string;
  email: string | null;
  /** True only when the provider vouches that the user owns this address. */
  emailVerified: boolean;
  name: string;
}

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const MICROSOFT_JWKS = createRemoteJWKSet(
  new URL('https://login.microsoftonline.com/common/discovery/v2.0/keys'),
);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /** Public, non-secret config the login page needs to render provider buttons. */
  publicConfig() {
    return {
      google: { enabled: !!this.clientId('google'), clientId: this.clientId('google') ?? null },
      microsoft: { enabled: !!this.clientId('microsoft'), clientId: this.clientId('microsoft') ?? null },
    };
  }

  private clientId(provider: OAuthProvider): string | undefined {
    const key = provider === 'google' ? 'GOOGLE_CLIENT_ID' : 'MICROSOFT_CLIENT_ID';
    return this.config.get<string>(key) || undefined;
  }

  // ---------------------------------------------------------------- verify

  async verifyIdToken(provider: OAuthProvider, idToken: string, nonce?: string): Promise<VerifiedIdentity> {
    const audience = this.clientId(provider);
    if (!audience) {
      throw new ServiceUnavailableException(`Sign-in with ${provider} is not configured`);
    }

    let payload: JWTPayload;
    try {
      if (provider === 'google') {
        ({ payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
          audience,
          issuer: ['https://accounts.google.com', 'accounts.google.com'],
          algorithms: ['RS256'],
        }));
      } else {
        // Multi-tenant endpoint: the issuer embeds the caller's directory id, so validate it by shape.
        ({ payload } = await jwtVerify(idToken, MICROSOFT_JWKS, { audience, algorithms: ['RS256'] }));
        const tid = String(payload['tid'] ?? '');
        if (!GUID.test(tid) || payload.iss !== `https://login.microsoftonline.com/${tid}/v2.0`) {
          throw new Error('invalid microsoft issuer');
        }
      }
    } catch (err) {
      // Do not leak verification details or the token itself.
      this.logger.warn(`${provider} id token rejected: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid or expired sign-in token');
    }

    if (nonce && payload['nonce'] !== nonce) {
      throw new UnauthorizedException('Invalid or expired sign-in token');
    }
    if (!payload.sub) throw new UnauthorizedException('Invalid or expired sign-in token');

    if (provider === 'google') {
      return {
        provider,
        subject: payload.sub,
        email: typeof payload['email'] === 'string' ? (payload['email'] as string).toLowerCase() : null,
        emailVerified: payload['email_verified'] === true || payload['email_verified'] === 'true',
        name: String(payload['name'] ?? payload['email'] ?? 'Google user'),
      };
    }

    // Microsoft: the `email` claim is NOT proof of ownership for multi-tenant apps (nOAuth).
    // Only trust it when the optional claim xms_edov (email domain owner verified) is present.
    const email = (payload['email'] ?? payload['preferred_username']) as string | undefined;
    const edov = payload['xms_edov'];
    return {
      provider,
      subject: `${payload['tid']}.${payload['oid'] ?? payload.sub}`,
      email: typeof email === 'string' && email.includes('@') ? email.toLowerCase() : null,
      emailVerified: edov === true || edov === '1' || edov === 1 || edov === 'true',
      name: String(payload['name'] ?? email ?? 'Microsoft user'),
    };
  }

  // ----------------------------------------------------------------- login

  async login(provider: OAuthProvider, idToken: string, tenantDomain: string, nonce?: string) {
    const identity = await this.verifyIdToken(provider, idToken, nonce);

    const tenant = await this.prisma.tenant.findUnique({ where: { domain: tenantDomain.trim().toLowerCase() } });
    if (!tenant || tenant.status !== 'active') {
      // Same message as other denials so workspaces cannot be enumerated.
      throw new ForbiddenException('Sign-in is not available for this account');
    }

    // 1. Known identity
    const existing = await this.prisma.oAuthIdentity.findUnique({
      where: { provider_subject_tenantId: { provider, subject: identity.subject, tenantId: tenant.id } },
      include: { user: true },
    });
    if (existing) return this.issue(existing.user);

    // 2. Verified email matches a user an admin already created: link it
    if (identity.email && identity.emailVerified) {
      const user = await this.prisma.user.findFirst({ where: { email: identity.email, tenantId: tenant.id } });
      if (user) {
        await this.link(provider, identity, user.id, tenant.id);
        if (!user.emailVerified) {
          await this.prisma.user.update({
            where: { id: user.id },
            data: { emailVerified: true, emailVerifiedAt: new Date() },
          });
        }
        return this.issue(user);
      }
    }

    // 3. Just-in-time provisioning, only for domains the tenant admin allow-listed
    if (identity.email && identity.emailVerified) {
      const sso = ((tenant.settings as any)?.sso ?? {}) as { allowedDomains?: string[]; defaultRole?: string };
      const domain = identity.email.split('@')[1];
      if ((sso.allowedDomains ?? []).map((d) => d.toLowerCase()).includes(domain)) {
        const randomPassword = await hashPassword(randomBytes(32).toString('hex')); // unusable password
        const user = await this.prisma.user.create({
          data: {
            email: identity.email,
            name: identity.name,
            password: randomPassword,
            role: sso.defaultRole && sso.defaultRole !== 'admin' ? sso.defaultRole : 'user',
            tenantId: tenant.id,
            emailVerified: true,
            emailVerifiedAt: new Date(),
          },
        });
        await this.link(provider, identity, user.id, tenant.id);
        return this.issue(user);
      }
    }

    throw new ForbiddenException(
      'No account is linked to this sign-in. Ask a workspace admin to invite you, or sign in with your password and link the provider from Security settings.',
    );
  }

  // ------------------------------------------------- link / unlink / listing

  async linkToUser(provider: OAuthProvider, idToken: string, user: { id: string; tenantId: string }, nonce?: string) {
    const identity = await this.verifyIdToken(provider, idToken, nonce);
    await this.link(provider, identity, user.id, user.tenantId);
    return { linked: true, provider };
  }

  async listIdentities(userId: string, tenantId: string) {
    return this.prisma.oAuthIdentity.findMany({
      where: { userId, tenantId },
      select: { id: true, provider: true, email: true, createdAt: true },
    });
  }

  async unlink(userId: string, tenantId: string, provider: OAuthProvider) {
    await this.prisma.oAuthIdentity.deleteMany({ where: { userId, tenantId, provider } });
    return { unlinked: true };
  }

  private async link(provider: OAuthProvider, identity: VerifiedIdentity, userId: string, tenantId: string) {
    const taken = await this.prisma.oAuthIdentity.findUnique({
      where: { provider_subject_tenantId: { provider, subject: identity.subject, tenantId } },
    });
    if (taken && taken.userId !== userId) {
      throw new ConflictException('This account is already linked to another user');
    }
    if (taken) return taken;
    const mine = await this.prisma.oAuthIdentity.findFirst({ where: { userId, tenantId, provider } });
    if (mine) throw new BadRequestException(`A ${provider} account is already linked; unlink it first`);
    return this.prisma.oAuthIdentity.create({
      data: { provider, subject: identity.subject, email: identity.email, userId, tenantId },
    });
  }

  private issue(user: { id: string; email: string; tenantId: string; status: string; password?: string; [k: string]: any }) {
    if (user.status !== 'active') throw new ForbiddenException('Account is disabled');
    const safe = publicUser(user);
    return {
      access_token: this.jwt.sign({ email: user.email, sub: user.id, tenantId: user.tenantId }),
      user: safe,
    };
  }
}
