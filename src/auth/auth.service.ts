import { Injectable, ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from '../email/email.service';
import * as bcrypt from 'bcrypt';
import { RegisterDto, RegisterTenantDto } from '../common/validation/schemas';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private redisService: RedisService,
    private emailService: EmailService,
    private configService: ConfigService,
  ) {}

  async registerTenant(registerDto: RegisterTenantDto) {
    const existingTenant = await this.prisma.tenant.findUnique({
      where: { domain: registerDto.domain },
    });

    if (existingTenant) {
      throw new ConflictException('Domain already exists');
    }

    const tenant = await this.prisma.tenant.create({
      data: {
        name: registerDto.tenantName,
        domain: registerDto.domain,
      },
    });

    const hashedPassword = await bcrypt.hash(registerDto.password, 10);
    
    const user = await this.prisma.user.create({
      data: {
        email: registerDto.email,
        password: hashedPassword,
        name: registerDto.name,
        tenantId: tenant.id,
        role: 'admin',
      },
    });

    // Send OTP for email verification
    await this.sendVerificationOTP(user.email, user.tenantId, user.name);

    const { password, ...userResult } = user;
    return {
      tenant,
      user: userResult,
      access_token: this.jwtService.sign({ email: user.email, sub: user.id, tenantId: user.tenantId }),
      message: 'Registration successful. Please check your email for verification code.',
    };
  }

  async signup(signupDto: RegisterDto) {
    const existingUser = await this.prisma.user.findFirst({
      where: { email: signupDto.email, tenantId: signupDto.tenantId },
    });

    if (existingUser) {
      throw new ConflictException('User already exists');
    }

    const hashedPassword = await bcrypt.hash(signupDto.password, 10);
    
    const user = await this.prisma.user.create({
      data: {
        email: signupDto.email,
        password: hashedPassword,
        name: signupDto.name,
        tenantId: signupDto.tenantId,
        role: 'user',
      },
    });

    const { password, ...result } = user;
    return {
      user: result,
      access_token: this.jwtService.sign({ email: user.email, sub: user.id, tenantId: user.tenantId }),
    };
  }

  async validateUser(email: string, password: string, tenantId: string) {
    const user = await this.prisma.user.findFirst({
      where: { email, tenantId },
    });

    if (user && await bcrypt.compare(password, user.password)) {
      const { password, ...result } = user;
      return result;
    }
    return null;
  }

  async login(user: any) {
    const payload = { email: user.email, sub: user.id, tenantId: user.tenantId };
    return {
      access_token: this.jwtService.sign(payload),
    };
  }

  async getAllTenants() {
    const tenants = await this.prisma.tenant.findMany({
      select: {
        id: true,
        name: true,
        domain: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            users: true,
            contacts: true,
            leads: true,
            opportunities: true,
            tasks: true,
            tickets: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return tenants;
  }

  // OTP Verification Methods
  private generateOTP(): string {
    const length = this.configService.get<number>('OTP_LENGTH') || 6;
    const digits = '0123456789';
    let otp = '';
    for (let i = 0; i < length; i++) {
      otp += digits[Math.floor(Math.random() * digits.length)];
    }
    return otp;
  }

  async sendVerificationOTP(email: string, tenantId: string, name?: string): Promise<void> {
    // Find user
    const user = await this.prisma.user.findFirst({
      where: { email, tenantId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.emailVerified) {
      throw new BadRequestException('Email already verified');
    }

    // Check resend cooldown
    const canResend = await this.redisService.canResendOTP(email);
    if (!canResend) {
      const remaining = await this.redisService.getResendCooldownRemaining(email);
      throw new BadRequestException(`Please wait ${remaining} seconds before requesting a new code`);
    }

    // Generate and store OTP
    const otp = this.generateOTP();
    const expiryMinutes = this.configService.get<number>('OTP_EXPIRY_MINUTES') || 10;
    await this.redisService.setOTP(email, otp, expiryMinutes);

    // Set resend cooldown
    const cooldownSeconds = this.configService.get<number>('OTP_RESEND_COOLDOWN_SECONDS') || 60;
    await this.redisService.setResendCooldown(email, cooldownSeconds);

    // Send email
    await this.emailService.sendOTPEmail(email, otp, name || user.name);
  }

  async verifyEmailOTP(email: string, otp: string, tenantId: string): Promise<any> {
    // Find user
    const user = await this.prisma.user.findFirst({
      where: { email, tenantId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.emailVerified) {
      throw new BadRequestException('Email already verified');
    }

    // Check attempts
    const attempts = await this.redisService.getAttempts(email);
    if (attempts >= 5) {
      throw new BadRequestException('Too many failed attempts. Please request a new code.');
    }

    // Get stored OTP
    const storedOTP = await this.redisService.getOTP(email);
    if (!storedOTP) {
      throw new BadRequestException('OTP expired or not found. Please request a new code.');
    }

    // Verify OTP
    if (storedOTP !== otp) {
      await this.redisService.incrementAttempts(email);
      throw new BadRequestException('Invalid OTP code');
    }

    // Update user as verified
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerifiedAt: new Date(),
      },
    });

    // Clean up Redis
    await this.redisService.deleteOTP(email);
    await this.redisService.resetAttempts(email);

    // Send welcome email
    await this.emailService.sendWelcomeEmail(email, user.name);

    return {
      message: 'Email verified successfully',
      emailVerified: true,
    };
  }

  async resendVerificationOTP(email: string, tenantId: string): Promise<any> {
    await this.sendVerificationOTP(email, tenantId);
    return {
      message: 'Verification code sent successfully',
    };
  }
}