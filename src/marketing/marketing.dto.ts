import { IsBoolean, IsDateString, IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CampaignDto {
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsIn(['email', 'sms', 'social']) channel!: 'email' | 'sms' | 'social';
  @IsOptional() @IsString() @MaxLength(300) subject?: string;
  @IsString() @MinLength(1) @MaxLength(50000) content!: string;
  @IsOptional() @IsUUID() smartListId?: string;
  @IsOptional() @IsDateString() scheduledAt?: string;
}
export class UpdateCampaignDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(300) subject?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50000) content?: string;
  @IsOptional() @IsUUID() smartListId?: string;
  @IsOptional() @IsDateString() scheduledAt?: string;
}

export class LandingPageDto {
  @IsString() @MinLength(1) @MaxLength(150) title!: string;
  @IsString() @MinLength(1) @MaxLength(200) headline!: string;
  @IsString() @MinLength(1) @MaxLength(20000) body!: string;
  @IsOptional() @IsString() @MaxLength(40) ctaLabel?: string;
  @IsOptional() @IsString() @MaxLength(60) leadSource?: string;
  @IsOptional() @IsBoolean() published?: boolean;
}
export class UpdateLandingPageDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(150) title?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) headline?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(20000) body?: string;
  @IsOptional() @IsString() @MaxLength(40) ctaLabel?: string;
  @IsOptional() @IsString() @MaxLength(60) leadSource?: string;
  @IsOptional() @IsBoolean() published?: boolean;
}

export class LandingSubmitDto {
  @IsString() @MinLength(1) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) company?: string;
  /** campaign recipient token carried by the link in the email */
  @IsOptional() @IsString() @MaxLength(64) r?: string;
  /** honeypot */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}
