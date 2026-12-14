import { Body, Controller, Get, HttpCode, Post, Request, UseGuards } from '@nestjs/common';
import { IsString, Length, MaxLength, MinLength } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { AuditService } from '../audit/audit.service';
import { SecurityService } from './security.service';

class ChangePasswordDto {
  @IsString() @MaxLength(256) currentPassword!: string;
  @IsString() @MinLength(10) @MaxLength(128) newPassword!: string;
}
class CodeDto {
  @IsString() @Length(6, 20) code!: string;
}
class DisableDto extends CodeDto {
  @IsString() @MaxLength(256) password!: string;
}
class LoginCodeDto extends CodeDto {
  @IsString() @MinLength(20) @MaxLength(2000) challengeToken!: string;
}

@Controller('auth')
export class SecurityController {
  constructor(private readonly security: SecurityService, private readonly audit: AuditService) {}

  @Get('security')
  @UseGuards(JwtAuthGuard, TenantGuard)
  overview(@Request() r: any) {
    return this.security.overview(r.user.id, r.tenantId);
  }

  @Post('security/change-password')
  @UseGuards(JwtAuthGuard, TenantGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async changePassword(@Request() r: any, @Body() d: ChangePasswordDto) {
    const result = await this.security.changePassword(r.user.id, r.tenantId, d.currentPassword, d.newPassword);
    await this.audit.fromRequest(r, 'auth.password_changed', 'user', r.user.id);
    return result;
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard, TenantGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  setup(@Request() r: any) {
    return this.security.beginSetup(r.user.id, r.tenantId);
  }

  @Post('2fa/enable')
  @UseGuards(JwtAuthGuard, TenantGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async enable(@Request() r: any, @Body() d: CodeDto) {
    const result = await this.security.enable(r.user.id, r.tenantId, d.code);
    await this.audit.fromRequest(r, 'auth.2fa_enabled', 'user', r.user.id);
    return result;
  }

  @Post('2fa/disable')
  @UseGuards(JwtAuthGuard, TenantGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async disable(@Request() r: any, @Body() d: DisableDto) {
    const result = await this.security.disable(r.user.id, r.tenantId, d.password, d.code);
    await this.audit.fromRequest(r, 'auth.2fa_disabled', 'user', r.user.id);
    return result;
  }

  /** Second step of sign-in for accounts with two-factor on. */
  @Post('2fa/login')
  @HttpCode(201)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Request() r: any, @Body() d: LoginCodeDto) {
    const { tenantId, ...session } = await this.security.completeLogin(d.challengeToken, d.code);
    await this.audit.record({ tenantId, actorId: session.user.id, actorEmail: session.user.email, action: 'auth.login', metadata: { method: 'password+2fa' }, ip: r.ip });
    return session;
  }
}
