import { Injectable, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { RegisterDto, RegisterTenantDto } from '../common/validation/schemas';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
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

    const { password, ...userResult } = user;
    return {
      tenant,
      user: userResult,
      access_token: this.jwtService.sign({ email: user.email, sub: user.id, tenantId: user.tenantId }),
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
}