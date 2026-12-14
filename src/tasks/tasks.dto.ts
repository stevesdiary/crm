import { PartialType } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export const TASK_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;

export class CreateTaskDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsIn(TASK_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsIn(TASK_PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsISO8601() dueDate?: string;
  @IsOptional() @IsUUID('all') assignedTo?: string;
  @IsOptional() @IsUUID('all') contactId?: string;
}
export class UpdateTaskDto extends PartialType(CreateTaskDto) {}

export class TaskQuery {
  @IsOptional() @IsIn(TASK_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsIn(['true', 'false']) mine?: string;
}
