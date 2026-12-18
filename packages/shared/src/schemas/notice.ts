import { z } from "zod";

export const noticeSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10_000),
  publishedAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
});

export const createNoticeRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(5_000),
  expiresAt: z.string().datetime()
    .refine((expiresAt) => Date.parse(expiresAt) > Date.now(), "Must be in the future")
    .optional(),
});

export type Notice = z.infer<typeof noticeSchema>;
export type CreateNoticeRequest = z.infer<typeof createNoticeRequestSchema>;
