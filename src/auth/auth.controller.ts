import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UnauthorizedException,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from './jwt-auth.guard';
import { TenantGuard } from './tenant.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { OAuthService, OAuthProvider, OAUTH_PROVIDERS } from './oauth.service';
import { OAuthLinkDto, OAuthLoginDto, SsoSettingsDto } from './oauth.dto';
import { AuthService } from './auth.service';
import { AuditService } from '../audit/audit.service';
import { ZodValidationPipe } from '../common/validation';
import { registerSchema, RegisterDto, registerTenantSchema, RegisterTenantDto } from '../common/validation/schemas';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private oauthService: OAuthService,
    private audit: AuditService,
  ) {}

  private provider(raw: string): OAuthProvider {
    if (!OAUTH_PROVIDERS.includes(raw as OAuthProvider)) {
      throw new BadRequestException('Unsupported provider');
    }
    return raw as OAuthProvider;
  }

  @Post('register-tenant')
  @UsePipes(new ZodValidationPipe(registerTenantSchema))
  async registerTenant(@Body() registerDto: RegisterTenantDto) {
    return this.authService.registerTenant(registerDto);
  }

  @Post('signup')
  @UsePipes(new ZodValidationPipe(registerSchema))
  async signup(@Body() signupDto: RegisterDto) {
    return this.authService.signup(signupDto);
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Request() req: any, @Body() loginDto: { email: string; password: string; tenantId: string }) {
    const user = await this.authService.validateUser(
      loginDto.email,
      loginDto.password,
      loginDto.tenantId,
    );

    if (!user) {
      const tenantId = await this.authService.tenantIdFor(loginDto.tenantId);
      if (tenantId) {
        await this.audit.record({ tenantId, action: 'auth.login_failed', actorEmail: String(loginDto.email).slice(0, 200), ip: req.ip });
      }
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.totpEnabled) {
      // Password was right; a code from the authenticator is still needed
      return { requiresTwoFactor: true, challengeToken: this.authService.createTwoFactorChallenge(user.id) };
    }

    await this.audit.record({ tenantId: user.tenantId, actorId: user.id, actorEmail: user.email, action: 'auth.login', metadata: { method: 'password' }, ip: req.ip });
    return this.authService.login(user);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Request() req: any) {
    return req.user;
  }

  // ---- Sign in with Google / Microsoft -------------------------------------

  /** Public: which providers are enabled and their (public) client ids. */
  @Get('oauth/config')
  oauthConfig() {
    return this.oauthService.publicConfig();
  }

  @Post('oauth/:provider')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async oauthLogin(@Request() req: any, @Param('provider') provider: string, @Body() dto: OAuthLoginDto) {
    const result = await this.oauthService.login(this.provider(provider), dto.idToken, dto.tenantDomain, dto.nonce);
    await this.audit.record({ tenantId: result.user.tenantId, actorId: result.user.id, actorEmail: result.user.email, action: 'auth.login', metadata: { method: provider }, ip: req.ip });
    return result;
  }

  @Get('oauth/identities/me')
  @UseGuards(JwtAuthGuard, TenantGuard)
  identities(@Request() req: any) {
    return this.oauthService.listIdentities(req.user.id, req.tenantId);
  }

  @Post('oauth/:provider/link')
  @UseGuards(JwtAuthGuard, TenantGuard)
  link(@Request() req: any, @Param('provider') provider: string, @Body() dto: OAuthLinkDto) {
    return this.oauthService.linkToUser(this.provider(provider), dto.idToken, req.user, dto.nonce);
  }

  @Delete('oauth/:provider')
  @UseGuards(JwtAuthGuard, TenantGuard)
  unlink(@Request() req: any, @Param('provider') provider: string) {
    return this.oauthService.unlink(req.user.id, req.tenantId, this.provider(provider));
  }

  /** Admin: which email domains may self-provision through SSO. */
  @Patch('sso/settings')
  @UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
  @Roles('admin')
  async updateSso(@Request() req: any, @Body() dto: SsoSettingsDto) {
    const result = await this.authService.updateSsoSettings(req.tenantId, dto);
    await this.audit.fromRequest(req, 'sso.settings_updated', 'tenant', req.tenantId, { allowedDomains: dto.allowedDomains });
    return result;
  }
}