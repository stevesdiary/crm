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
import { ZodValidationPipe } from '../common/validation';
import { registerSchema, RegisterDto, registerTenantSchema, RegisterTenantDto } from '../common/validation/schemas';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private oauthService: OAuthService,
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
  async login(@Body() loginDto: { email: string; password: string; tenantId: string }) {
    const user = await this.authService.validateUser(
      loginDto.email,
      loginDto.password,
      loginDto.tenantId,
    );
    
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }
    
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
  oauthLogin(@Param('provider') provider: string, @Body() dto: OAuthLoginDto) {
    return this.oauthService.login(this.provider(provider), dto.idToken, dto.tenantDomain, dto.nonce);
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
  updateSso(@Request() req: any, @Body() dto: SsoSettingsDto) {
    return this.authService.updateSsoSettings(req.tenantId, dto);
  }

  @Get('tenants')
  async getAllTenants() {
    return this.authService.getAllTenants();
  }
}