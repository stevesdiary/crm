import { PartialType } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateAccountDto {
  @IsString() @MinLength(1) @MaxLength(255) name!: string;
  @IsOptional() @IsString() @MaxLength(100) industry?: string;
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(500) website?: string;
  @IsOptional() @IsString() @MaxLength(30) @Matches(/^[0-9+()\-.\s]*$/, { message: 'phone may only contain digits and + ( ) - .' }) phone?: string;
  @IsOptional() @IsObject() address?: Record<string, unknown>;
  @IsOptional() @IsObject() customFields?: Record<string, unknown>;
  // tenantId is never accepted from the client; it comes from the signed-in user
}

export class UpdateAccountDto extends PartialType(CreateAccountDto) {}
