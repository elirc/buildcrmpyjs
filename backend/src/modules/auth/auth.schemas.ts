import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),
  firstName: z.string().min(1).max(60),
  lastName: z.string().min(1).max(60),
  role: z.unknown().optional()
}).strict().superRefine((value, ctx) => {
  if ("role" in value && value.role !== undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["role"], message: "role cannot be set during registration" });
  }
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72)
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1)
});
