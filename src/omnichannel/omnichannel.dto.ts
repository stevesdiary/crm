import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export const CHANNELS = ['email', 'call', 'sms', 'chat', 'social', 'whatsapp', 'meeting', 'web_form', 'note'] as const;
export const OUTCOMES = ['connected', 'voicemail', 'no_answer', 'busy', 'wrong_number', 'replied', 'none'] as const;

export class LogInteractionDto {
  @IsIn(CHANNELS as unknown as string[]) channel!: string;
  @IsOptional() @IsIn(['inbound', 'outbound']) direction?: 'inbound' | 'outbound';
  @IsOptional() @IsString() @MaxLength(300) subject?: string;
  @IsOptional() @IsString() @MaxLength(10000) body?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() ticketId?: string;
  @IsOptional() @IsInt() @Min(0) @Max(86400) durationSec?: number;
  @IsOptional() @IsIn(OUTCOMES as unknown as string[]) outcome?: string;
  @IsOptional() @IsDateString() occurredAt?: string;
}

export class SendEmailDto {
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsString() @MinLength(1) @MaxLength(200) @Matches(/^[^\r\n]+$/, { message: 'subject must be a single line' }) subject!: string;
  @IsString() @MinLength(1) @MaxLength(10000) body!: string;
}
