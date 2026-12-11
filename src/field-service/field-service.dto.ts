import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class TechnicianDto {
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(40, { each: true }) skills!: string[];
}
export class UpdateTechnicianDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(40, { each: true }) skills?: string[];
}

export class WorkOrderDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsIn(['low', 'medium', 'high', 'urgent']) priority?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) requiredSkills?: string[];
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() ticketId?: string;
}
export class UpdateWorkOrderDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @IsIn(['low', 'medium', 'high', 'urgent']) priority?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) requiredSkills?: string[];
  @IsOptional() @IsString() @MaxLength(300) address?: string;
}
export class ScheduleDto {
  @IsUUID() technicianId!: string;
  @IsDateString() start!: string;
  @IsDateString() end!: string;
}
export class AutoAssignDto {
  @IsDateString() start!: string;
  @IsOptional() @IsInt() @Min(15) @Max(1440) durationMin?: number;
}
export class CompleteDto {
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
}
