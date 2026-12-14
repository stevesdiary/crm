import { IsString, IsEmail, IsOptional, IsInt, IsObject } from 'class-validator';
import { PartialType } from '@nestjs/swagger';

export class CreateLeadDto {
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

  @IsString()
  @IsOptional()
  status?: string;

  @IsInt()
  @IsOptional()
  score?: number;

  @IsString()
  @IsOptional()
  assignedTo?: string;

  @IsObject()
  @IsOptional()
  customFields?: any;

  // tenantId is never accepted from the client; it comes from the JWT
}

export class UpdateLeadDto extends PartialType(CreateLeadDto) {}
