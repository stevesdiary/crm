import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, RedisClientType } from 'redis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client!: RedisClientType;
  private readonly logger = new Logger(RedisService.name);

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('REDIS_URL') || 'redis://localhost:6379';
    
    this.client = createClient({
      url: redisUrl,
    });

    this.client.on('error', (err) => {
      this.logger.error('Redis Client Error', err);
    });

    this.client.on('connect', () => {
      this.logger.log('Redis client connected');
    });

    await this.client.connect();
    this.logger.log('Redis connection successful');
  }

  async onModuleDestroy() {
    await this.client.quit();
    this.logger.log('Redis connection closed');
  }

  // OTP Management Methods
  async setOTP(email: string, otp: string, expiryMinutes: number): Promise<void> {
    const key = `otp:${email}`;
    const expirySeconds = expiryMinutes * 60;
    await this.client.setEx(key, expirySeconds, otp);
    this.logger.log(`OTP set for ${email}, expires in ${expiryMinutes} minutes`);
  }

  async getOTP(email: string): Promise<string | null> {
    const key = `otp:${email}`;
    return await this.client.get(key);
  }

  async deleteOTP(email: string): Promise<void> {
    const key = `otp:${email}`;
    await this.client.del(key);
    this.logger.log(`OTP deleted for ${email}`);
  }

  async incrementAttempts(email: string): Promise<number> {
    const key = `otp:attempts:${email}`;
    const attempts = await this.client.incr(key);
    
    // Set expiry for attempts counter (1 hour)
    if (attempts === 1) {
      await this.client.expire(key, 3600);
    }
    
    return attempts;
  }

  async getAttempts(email: string): Promise<number> {
    const key = `otp:attempts:${email}`;
    const attempts = await this.client.get(key);
    return attempts ? parseInt(attempts, 10) : 0;
  }

  async resetAttempts(email: string): Promise<void> {
    const key = `otp:attempts:${email}`;
    await this.client.del(key);
  }

  // Resend rate limiting
  async canResendOTP(email: string): Promise<boolean> {
    const key = `otp:resend:${email}`;
    const lastSent = await this.client.get(key);
    return !lastSent; // Can resend if no recent send
  }

  async setResendCooldown(email: string, cooldownSeconds: number): Promise<void> {
    const key = `otp:resend:${email}`;
    await this.client.setEx(key, cooldownSeconds, Date.now().toString());
  }

  async getResendCooldownRemaining(email: string): Promise<number> {
    const key = `otp:resend:${email}`;
    const ttl = await this.client.ttl(key);
    return ttl > 0 ? ttl : 0;
  }

  // Generic helpers for security counters and one-time markers
  async incrWithExpire(key: string, ttlSeconds: number): Promise<number> {
    const n = await this.client.incr(key);
    if (n === 1) await this.client.expire(key, ttlSeconds);
    return n;
  }

  async getCount(key: string): Promise<number> {
    const v = await this.client.get(key);
    return v ? parseInt(v, 10) : 0;
  }

  /** Returns true only for the first caller within the TTL (SET NX). */
  async setOnce(key: string, ttlSeconds: number): Promise<boolean> {
    const r = await this.client.set(key, '1', { NX: true, EX: ttlSeconds });
    return r === 'OK';
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }
}
