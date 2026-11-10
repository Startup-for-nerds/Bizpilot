// Helpers for receipt photos: validation and client-side compression (phone photos are often 5–10 MB).

export const MAX_FILES_PER_RECORD = 5;
export const MAX_BYTES = 5 * 1024 * 1024; // must match the bucket limit in migration 004
const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024; // we shrink images before upload, so allow bigger originals
const MAX_DIMENSION = 1600;

export const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf",
};

export const ACCEPT_ATTR = "image/*,application/pdf";
export const isImage = (mime: string) => mime.startsWith("image/");
export const extFor = (mime: string) => ALLOWED_TYPES[mime] ?? "bin";

export function formatBytes(n: number) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Quick check used when files are picked. */
export function checkPicked(file: File): string | null {
  if (!ALLOWED_TYPES[file.type]) return `"${file.name}" is not supported. Use a photo (JPG, PNG, WebP, HEIC) or a PDF.`;
  if (file.type === "application/pdf" && file.size > MAX_BYTES) return `"${file.name}" is larger than 5 MB.`;
  if (isImage(file.type) && file.size > MAX_RAW_IMAGE_BYTES) return `"${file.name}" is too large.`;
  return null;
}

async function shrink(file: File): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff"; // PNGs with transparency become white instead of black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    if (!blob) return null;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return null; // e.g. HEIC on a browser that cannot decode it
  }
}

/** Validates and (for images) compresses. Returns the file to upload, or an error message. */
export async function prepareForUpload(file: File): Promise<{ file: File } | { error: string }> {
  const bad = checkPicked(file);
  if (bad) return { error: bad };
  let out = file;
  if (isImage(file.type)) {
    const small = await shrink(file);
    if (small && (small.size < file.size || file.size > MAX_BYTES)) out = small;
  }
  if (out.size > MAX_BYTES) return { error: `"${file.name}" is still larger than 5 MB after compression. Try a smaller photo.` };
  return { file: out };
}
