import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import * as fs from 'fs';
import * as path from 'path';
import * as handlebars from 'handlebars';

@Injectable()
export class EmailService {
  private transporter: Transporter;
  private readonly logger = new Logger(EmailService.name);

  constructor(private configService: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: this.configService.get<number>('SMTP_PORT'),
      secure: this.configService.get<number>('SMTP_PORT') === 465, // true for 465, false for other ports
      // fail fast instead of hanging a request or the sequence runner for minutes
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      auth: {
        user: this.configService.get<string>('SMTP_USER'),
        pass: this.configService.get<string>('SMTP_PASSWORD'),
      },
    });
  }

  async sendOTPEmail(email: string, otp: string, name: string): Promise<void> {
    try {
      const expiryMinutes = this.configService.get<number>('OTP_EXPIRY_MINUTES') || 10;
      
      // Load and compile template
      const templatePath = path.join(__dirname, 'templates', 'otp-email.hbs');
      const templateSource = fs.readFileSync(templatePath, 'utf-8');
      const template = handlebars.compile(templateSource);
      
      // Generate HTML
      const html = template({
        name,
        otp,
        expiryMinutes,
        year: new Date().getFullYear(),
      });

      // Send email
      await this.transporter.sendMail({
        from: `"${this.configService.get<string>('SMTP_FROM_NAME')}" <${this.configService.get<string>('SMTP_FROM_EMAIL')}>`,
        to: email,
        subject: 'Verify Your Email - OTP Code',
        html,
        text: `Hello ${name},\n\nYour verification code is: ${otp}\n\nThis code will expire in ${expiryMinutes} minutes.\n\nIf you didn't request this code, please ignore this email.`,
      });

      this.logger.log(`OTP email sent successfully to ${email}`);
    } catch (error) {
      this.logger.error(`Failed to send OTP email to ${email}`, (error as Error).stack);
      throw new Error('Failed to send verification email');
    }
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: `"${this.configService.get<string>('SMTP_FROM_NAME')}" <${this.configService.get<string>('SMTP_FROM_EMAIL')}>`,
        to: email,
        subject: 'Welcome to CRM System!',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #667eea;">Welcome to CRM System!</h2>
            <p>Hello ${name},</p>
            <p>Your email has been successfully verified. You can now access all features of our CRM system.</p>
            <p>If you have any questions, feel free to reach out to our support team.</p>
            <p>Best regards,<br>The CRM Team</p>
          </div>
        `,
        text: `Hello ${name},\n\nYour email has been successfully verified. You can now access all features of our CRM system.\n\nBest regards,\nThe CRM Team`,
      });

      this.logger.log(`Welcome email sent successfully to ${email}`);
    } catch (error) {
      this.logger.error(`Failed to send welcome email to ${email}`, (error as Error).stack);
      // Don't throw error for welcome email failure
    }
  }

  /** True when SMTP settings are present, so callers can tell "not configured" from "failed". */
  isConfigured(): boolean {
    return !!this.configService.get<string>('SMTP_HOST');
  }

  /** Generic transactional/marketing send. Throws on delivery failure. */
  async sendMail(to: string, subject: string, html: string, text?: string, replyTo?: string): Promise<void> {
    await this.transporter.sendMail({
      from: `"${this.configService.get<string>('SMTP_FROM_NAME')}" <${this.configService.get<string>('SMTP_FROM_EMAIL')}>`,
      to,
      ...(replyTo ? { replyTo } : {}),
      subject,
      html,
      text: text ?? html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    });
  }
}
