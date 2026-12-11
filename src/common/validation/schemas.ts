import { z } from 'zod';

// Common schemas
export const uuidSchema = z.string().uuid();
export const tenantIdSchema = z.object({ tenantId: uuidSchema });
export const idParamSchema = z.object({ id: uuidSchema });

// Contact schemas
export const createContactSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().optional(),
  phone: z.string().max(20).optional(),
  company: z.string().max(100).optional(),
  jobTitle: z.string().max(100).optional(),
  leadSource: z.string().max(50).optional(),
  tags: z.array(z.string()).optional(),
  customFields: z.record(z.string(), z.any()).optional(),
  tenantId: uuidSchema,
});

export const updateContactSchema = createContactSchema.partial().merge(tenantIdSchema);

// Lead schemas
export const createLeadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().optional(),
  phone: z.string().max(20).optional(),
  company: z.string().max(100).optional(),
  jobTitle: z.string().max(100).optional(),
  leadSource: z.string().max(50).optional(),
  status: z.enum(['new', 'contacted', 'qualified', 'lost']).default('new'),
  score: z.number().int().min(0).max(100).optional(),
  assignedTo: uuidSchema.optional(),
  customFields: z.record(z.string(), z.any()).optional(),
  tenantId: uuidSchema,
});

export const updateLeadSchema = createLeadSchema.partial().merge(tenantIdSchema);

// Opportunity schemas
export const createOpportunitySchema = z.object({
  name: z.string().min(1).max(255),
  amount: z.number().positive().optional(),
  stage: z.string().min(1).max(50),
  probability: z.number().int().min(0).max(100).optional(),
  expectedClose: z.string().datetime().optional(),
  contactId: uuidSchema.optional(),
  assignedTo: uuidSchema.optional(),
  customFields: z.record(z.string(), z.any()).optional(),
  tenantId: uuidSchema,
});

export const updateOpportunitySchema = createOpportunitySchema.partial().merge(tenantIdSchema);

// Task schemas
export const createTaskSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'cancelled']).default('pending'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  dueDate: z.string().datetime().optional(),
  assignedTo: uuidSchema.optional(),
  contactId: uuidSchema.optional(),
  tenantId: uuidSchema,
});

export const updateTaskSchema = createTaskSchema.partial().merge(tenantIdSchema);

// Ticket schemas
export const createTicketSchema = z.object({
  subject: z.string().min(1).max(255),
  description: z.string().optional(),
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).default('open'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  assignedTo: uuidSchema.optional(),
  contactId: uuidSchema.optional(),
  tenantId: uuidSchema,
});

export const updateTicketSchema = createTicketSchema.partial().merge(tenantIdSchema);

// Account schemas
export const createAccountSchema = z.object({
  name: z.string().min(1).max(255),
  industry: z.string().max(100).optional(),
  website: z.union([z.string().url(), z.literal('')]).optional(),
  phone: z.string().max(20).optional(),
  address: z.object({
    street: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    country: z.string().optional(),
  }).optional(),
  customFields: z.record(z.string(), z.any()).optional(),
  tenantId: uuidSchema,
});

export const updateAccountSchema = createAccountSchema.partial().merge(tenantIdSchema);

// Product schemas
export const createProductSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  price: z.number().positive().optional(),
  category: z.string().max(100).optional(),
  active: z.boolean().default(true),
  tenantId: uuidSchema,
});

export const updateProductSchema = createProductSchema.partial().merge(tenantIdSchema);

// Auth schemas
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(100),
  tenantId: uuidSchema,
});

export const registerTenantSchema = z.object({
  email: z.string().email().transform((v) => v.trim().toLowerCase()),
  password: z.string().min(10, 'Use at least 10 characters').max(128),
  name: z.string().min(1).max(100),
  tenantName: z.string().min(1).max(100),
  // the workspace name people type on the sign-in page; lowercase letters, digits and dashes
  domain: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/, 'Use 3-40 lowercase letters, numbers or dashes'),
});

// OTP verification schemas
export const sendOTPSchema = z.object({
  email: z.string().email(),
  tenantId: uuidSchema,
});

export const verifyOTPSchema = z.object({
  email: z.string().email(),
  otp: z.string().length(6),
  tenantId: uuidSchema,
});

export const resendOTPSchema = z.object({
  email: z.string().email(),
  tenantId: uuidSchema,
});

// Export types
export type CreateContactDto = z.infer<typeof createContactSchema>;
export type UpdateContactDto = z.infer<typeof updateContactSchema>;
export type CreateLeadDto = z.infer<typeof createLeadSchema>;
export type UpdateLeadDto = z.infer<typeof updateLeadSchema>;
export type CreateOpportunityDto = z.infer<typeof createOpportunitySchema>;
export type UpdateOpportunityDto = z.infer<typeof updateOpportunitySchema>;
export type CreateTaskDto = z.infer<typeof createTaskSchema>;
export type UpdateTaskDto = z.infer<typeof updateTaskSchema>;
export type CreateTicketDto = z.infer<typeof createTicketSchema>;
export type UpdateTicketDto = z.infer<typeof updateTicketSchema>;
export type CreateAccountDto = z.infer<typeof createAccountSchema>;
export type UpdateAccountDto = z.infer<typeof updateAccountSchema>;
export type CreateProductDto = z.infer<typeof createProductSchema>;
export type UpdateProductDto = z.infer<typeof updateProductSchema>;
export type LoginDto = z.infer<typeof loginSchema>;
export type RegisterDto = z.infer<typeof registerSchema>;
export type RegisterTenantDto = z.infer<typeof registerTenantSchema>;
export type SendOTPDto = z.infer<typeof sendOTPSchema>;
export type VerifyOTPDto = z.infer<typeof verifyOTPSchema>;
export type ResendOTPDto = z.infer<typeof resendOTPSchema>;
export type TenantIdDto = z.infer<typeof tenantIdSchema>;
export type IdParamDto = z.infer<typeof idParamSchema>;