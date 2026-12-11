import { IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateOpportunityDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000000) amount?: number;
  @IsOptional() @IsString() @MaxLength(60) stage?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsDateString() expectedClose?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() assignedTo?: string;
}
export class UpdateOpportunityDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) name?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000000) amount?: number;
  /** Stage changes go through the pipeline so history and probability stay consistent. */
  @IsOptional() @IsString() @MaxLength(60) stage?: string;
  @IsOptional() @IsDateString() expectedClose?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() assignedTo?: string;
}
