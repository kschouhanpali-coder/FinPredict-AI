import { z } from 'zod';
import { CATEGORIES } from './types.js';

export const CategorySchema = z.enum(CATEGORIES);
export const TransactionTypeSchema = z.enum(['expense', 'income', 'transfer']);

export const ColumnMappingSchema = z
  .object({
    date: z.string().min(1),
    description: z.string().min(1),
    amount: z.string().min(1).optional(),
    debit: z.string().min(1).optional(),
    credit: z.string().min(1).optional(),
    type: z.string().min(1).optional(),
    account: z.string().min(1).optional(),
    merchant: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.amount || (data.debit && data.credit) || data.debit || data.credit), {
    message: 'Column mapping must specify either "amount" or "debit"/"credit".',
  });

export const TransactionQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  category: CategorySchema.optional(),
  account: z.string().optional(),
  search: z.string().max(120).optional(),
  anomaliesOnly: z
    .union([z.boolean(), z.literal('true'), z.literal('false')])
    .transform((v) => v === true || v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});

export const UpdateTransactionCategorySchema = z.object({
  category: CategorySchema,
  applyToMerchant: z.boolean().default(true),
});

export const UpsertBudgetSchema = z.object({
  category: CategorySchema,
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Month must be YYYY-MM'),
  limit_amount: z.number().positive('Budget limit must be positive').max(1_000_000_000),
});

export const CreateGoalSchema = z.object({
  name: z.string().trim().min(1, 'Goal name is required').max(100),
  target_amount: z.number().positive('Target amount must be positive').max(1_000_000_000),
  saved_amount: z.number().min(0).max(1_000_000_000).default(0),
  target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Target date must be YYYY-MM-DD'),
});

export const UpdateGoalSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  target_amount: z.number().positive().max(1_000_000_000).optional(),
  saved_amount: z.number().min(0).max(1_000_000_000).optional(),
  target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const GenerateInsightSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  useLlm: z.boolean().default(false),
});

export const UpdateSettingsSchema = z.object({
  currency: z.string().trim().min(3).max(5).toUpperCase().optional(),
  llm_consent: z.boolean().optional(),
});

export const AnomalyActionSchema = z.object({
  dismissed: z.boolean().default(true),
});
