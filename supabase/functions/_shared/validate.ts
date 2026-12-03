// Input validation for Edge Functions (Security.md §6). Every function checks its body against a zod schema.
// Use z.object({...}).strict() so unknown fields are rejected, not silently passed along.
import { z } from "npm:zod@3";
import { HttpError } from "./http.ts";

export { z };

const MAX_BODY_BYTES = 64 * 1024;

/** Reads a JSON body (max 64 KB) and validates it. Throws a clean 400/413 on bad input. */
export async function parseBody<T extends z.ZodTypeAny>(req: Request, schema: T, maxBytes = MAX_BODY_BYTES): Promise<z.infer<T>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) throw new HttpError(415, "bad_content_type", "Send JSON.");
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new HttpError(413, "too_large", "The request is too large.");
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new HttpError(413, "too_large", "The request is too large.");

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad_json", "The request could not be read.");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first?.path?.length ? ` (${first.path.join(".")})` : "";
    throw new HttpError(400, "invalid_input", `Some information is missing or invalid${where}.`);
  }
  return result.data;
}

/** Common field shapes. */
export const fields = {
  uuid: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  money: z.number().finite().min(0).max(1_000_000_000).refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "at most 2 decimals"),
  shortText: z.string().trim().max(200),
};
