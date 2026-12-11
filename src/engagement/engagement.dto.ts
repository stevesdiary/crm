import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { OUTCOMES } from '../omnichannel/omnichannel.dto';

export class TemplateDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsString() @MinLength(1) @MaxLength(300) subject!: string;
  @IsString() @MinLength(1) @MaxLength(20000) body!: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
}
export class UpdateTemplateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(300) subject?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(20000) body?: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
}
export class RenderTemplateDto {
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() leadId?: string;
}

export class StepDto {
  @IsInt() @Min(0) @Max(365) dayOffset!: number; // days after the previous step (first step: after enrolment)
  @IsIn(['email', 'call', 'task']) type!: 'email' | 'call' | 'task';
  @IsOptional() @IsUUID() templateId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class SequenceDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => StepDto) steps!: StepDto[];
}
export class UpdateSequenceDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsIn(['active', 'paused']) status?: 'active' | 'paused';
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => StepDto) steps?: StepDto[];
}
export class EnrollDto {
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('4', { each: true }) contactIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('4', { each: true }) leadIds?: string[];
}

export class LogCallDto {
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsIn(OUTCOMES as unknown as string[]) outcome!: string;
  @IsOptional() @IsInt() @Min(0) @Max(86400) durationSec?: number;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
  @IsOptional() @IsIn(['inbound', 'outbound']) direction?: 'inbound' | 'outbound';
}

export class MeetingTypeDto {
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsInt() @Min(5) @Max(480) durationMin!: number;
}
export class MeetingDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsUUID() meetingTypeId?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() leadId?: string;
  @IsOptional() @IsUUID() hostId?: string;
  @IsDateString() startsAt!: string;
  @IsOptional() @IsInt() @Min(5) @Max(480) durationMin?: number;
  @IsOptional() @IsString() @MaxLength(300) location?: string;
}
export class MeetingStatusDto {
  @IsIn(['scheduled', 'completed', 'cancelled', 'no_show']) status!: string;
}
