import { Controller, Post, Body, UsePipes, Get } from '@nestjs/common';
import { AuthService } from './auth.service';
import { ZodValidationPipe } from '../common/validation';
import { registerSchema, RegisterDto, registerTenantSchema, RegisterTenantDto } from '../common/validation/schemas';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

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
  async login(@Body() loginDto: { email: string; password: string; tenantId: string }) {
    const user = await this.authService.validateUser(
      loginDto.email,
      loginDto.password,
      loginDto.tenantId,
    );
    
    if (!user) {
      throw new Error('Invalid credentials');
    }
    
    return this.authService.login(user);
  }

  @Get('tenants')
  async getAllTenants() {
    return this.authService.getAllTenants();
  }
}