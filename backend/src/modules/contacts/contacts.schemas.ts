import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const createContactSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(120).optional(),
  phone: optionalText(40),
  jobTitle: optionalText(80),
  companyId: z.string().uuid().optional()
}).strict();

// PATCH: every field optional, but at least one must be present, and unknown keys are still refused.
export const updateContactSchema = createContactSchema.partial().strict().refine(
  (value) => Object.values(value).some((field) => field !== undefined),
  { message: "At least one field must be provided" }
);

export const listContactsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional()
});

export type CreateContactInput = z.infer<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
export type ListContactsQuery = z.infer<typeof listContactsQuerySchema>;
