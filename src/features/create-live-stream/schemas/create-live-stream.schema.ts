import { z } from "zod";

export const ALLOWED_THUMBNAIL_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
export const ALLOWED_THUMBNAIL_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
export const MAX_THUMBNAIL_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
export const UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE =
  "Unsupported file format. Only JPG, JPEG, PNG, and WEBP images are allowed.";

export function isSupportedThumbnailFormatSync(file: File): boolean {
  const fileName = (file.name || "").trim().toLowerCase();
  const mimeType = (file.type || "").trim().toLowerCase();

  if (
    !fileName ||
    fileName.endsWith(".web.m") ||
    fileName.endsWith(".webm") ||
    !ALLOWED_THUMBNAIL_EXTENSIONS.test(fileName)
  ) {
    return false;
  }

  if (mimeType && !ALLOWED_THUMBNAIL_MIME_TYPES.has(mimeType)) {
    return false;
  }

  return true;
}

export async function hasValidThumbnailSignature(file: File): Promise<boolean> {
  try {
    const buffer = await file.slice(0, 12).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 4) return false;

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return true;
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return true;
    }

    // WEBP: "RIFF" (0..3) + "WEBP" (8..11)
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  } catch {
    return false;
  }
}

export async function validateThumbnailFile(
  file: File
): Promise<{ valid: boolean; error?: string }> {
  if (!isSupportedThumbnailFormatSync(file)) {
    return { valid: false, error: UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE };
  }

  const validSignature = await hasValidThumbnailSignature(file);
  if (!validSignature) {
    return { valid: false, error: UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE };
  }

  if (file.size > MAX_THUMBNAIL_SIZE_BYTES) {
    return { valid: false, error: "Thumbnail image size must be 5MB or less" };
  }

  return { valid: true };
}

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
          return isSupportedThumbnailFormatSync(val);
        }
        return true;
      },
      {
        message: UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE,
      }
    )
    .refine(
      (val) => {
        if (val instanceof File) {
          return val.size <= MAX_THUMBNAIL_SIZE_BYTES;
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
