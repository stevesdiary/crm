import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class StageDto {
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
  @IsInt() @Min(0) @Max(100) probability!: number;
  @IsOptional() @IsBoolean() isWon?: boolean;
  @IsOptional() @IsBoolean() isLost?: boolean;
}

export class UpdateStagesDto {
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(20)
  @ValidateNested({ each: true }) @Type(() => StageDto)
  stages!: StageDto[];
}

export class MoveStageDto {
  @IsString() @MinLength(1) @MaxLength(60) stage!: string;
}
