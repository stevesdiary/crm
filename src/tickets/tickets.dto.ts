import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const STATUSES = ['open', 'pending', 'resolved', 'closed'] as const;

export class CreateTicketDto {
  @IsString() @MinLength(1) @MaxLength(200) subject!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsIn(['web', 'email', 'phone', 'chat', 'social', 'portal']) channel?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() assignedTo?: string;
  @IsOptional() @IsEmail() requesterEmail?: string;
}

export class UpdateTicketDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) subject?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsIn(STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsUUID() contactId?: string;
  @IsOptional() @IsUUID() assignedTo?: string;
}

export class CommentDto {
  @IsString() @MinLength(1) @MaxLength(10000) body!: string;
  @IsOptional() @IsBoolean() isInternal?: boolean;
}

export class SlaPolicyDto {
  @IsIn(PRIORITIES as unknown as string[]) priority!: string;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsInt() @Min(1) @Max(525600) firstResponseMins!: number;
  @IsInt() @Min(1) @Max(525600) resolutionMins!: number;
}
