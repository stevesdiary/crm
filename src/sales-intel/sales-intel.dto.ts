import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';

export const OPS = ['eq', 'neq', 'contains', 'gt', 'gte', 'lt', 'lte', 'in', 'is_empty', 'not_empty'] as const;

export class FilterDto {
  @IsString() @MaxLength(40) field!: string;
  @IsIn(OPS as unknown as string[]) op!: (typeof OPS)[number];
  @IsOptional() value?: string | number | string[];
}

export class CreateSmartListDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsIn(['contact', 'lead']) entityType!: 'contact' | 'lead';
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => FilterDto) filters!: FilterDto[];
}

export class UpdateSmartListDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => FilterDto) filters?: FilterDto[];
}
