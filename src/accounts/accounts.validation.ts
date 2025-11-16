import { z } from 'zod';

// Address schema for nested validation
const addressSchema = z.object({
  street: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
}).optional();

// Create account validation schema
export const createAccountSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255, 'Name too long'),
  industry: z.string().max(100).optional(),
  website: z.union([z.string().url(), z.literal('')]).optional(),
  phone: z.string().max(20).optional(),
  address: addressSchema,
  customFields: z.record(z.string(), z.any()).optional(),
  tenantId: z.string().uuid('Invalid tenant ID'),
});

// Update account validation schema (all fields optional except tenantId)
export const updateAccountSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255, 'Name too long').optional(),
  industry: z.string().max(100).optional(),
  website: z.union([z.string().url(), z.literal('')]).optional(),
  phone: z.string().max(20).optional(),
  address: addressSchema,
  customFields: z.record(z.string(), z.any()).optional(),
  tenantId: z.string().uuid('Invalid tenant ID'),
});

// Query parameters validation
export const accountQuerySchema = z.object({
  tenantId: z.string().uuid('Invalid tenant ID'),
});

// Path parameters validation
export const accountParamsSchema = z.object({
  id: z.string().uuid('Invalid account ID'),
});

// Export types for TypeScript
export type CreateAccountDto = z.infer<typeof createAccountSchema>;
export type UpdateAccountDto = z.infer<typeof updateAccountSchema>;
export type AccountQueryDto = z.infer<typeof accountQuerySchema>;
export type AccountParamsDto = z.infer<typeof accountParamsSchema>;