import { IsString, IsEmail, IsOptional, IsObject } from 'class-validator';
import { PartialType } from '@nestjs/swagger';

export class CreateContactDto {
  @IsString()
  firstName!: string;

  @IsString()
  lastName!: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  company?: string;

  @IsString()
  @IsOptional()
  jobTitle?: string;

  @IsString()
  @IsOptional()
  leadSource?: string;

  @IsObject()
  @IsOptional()
  tags?: any;

  @IsObject()
  @IsOptional()
  customFields?: any;

  // tenantId is never accepted from the client; it comes from the JWT
}

export class UpdateContactDto extends PartialType(CreateContactDto) {}
