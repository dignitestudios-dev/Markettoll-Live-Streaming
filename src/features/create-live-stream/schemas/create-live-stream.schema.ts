import { z } from "zod";

export const createLiveStreamSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Live title must be at least 3 characters long")
    .max(100, "Live title cannot exceed 100 characters"),
  description: z
    .string()
    .max(500, "Description cannot exceed 500 characters")
    .optional()
    .or(z.literal("")),
  category: z.string().optional().or(z.literal("")),
  thumbnail: z
    .any()
    .optional()
    .nullable()
    .refine(
      (val) => {
        if (val instanceof File) {
          return val.size <= 5 * 1024 * 1024; // 5MB limit
        }
        return true;
      },
      {
        message: "Thumbnail image size must be 5MB or less",
      }
    ),
  selectedProductIds: z.array(z.string()),
});

export type CreateLiveStreamSchemaType = z.infer<typeof createLiveStreamSchema>;
