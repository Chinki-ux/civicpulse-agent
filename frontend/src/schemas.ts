import { z } from "zod";

// Har SSE event ka expected shape. Backend kuch aur bheje to hum use dikhate nahi.
export const StatusEvent = z.object({
  message: z.string().min(1),
});

export const ToolCallEvent = z.object({
  step: z.number().int().min(1),
  tool: z.string().min(1),
  arguments: z.string(),
});

export const ToolResultEvent = z.object({
  step: z.number().int().min(1),
  tool: z.string().min(1),
  result: z.string(),
});

export const FinalEvent = z.object({
  message: z.string().min(1),
});

export const ServerErrorEvent = z.object({
  message: z.string().min(1),
});

// JSON parse + Zod check. Galat ho to null deta hai, crash nahi karta.
export function parseEvent<T>(schema: z.ZodType<T>, raw: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(raw));
    if (result.success) return result.data;
    console.warn("Invalid server event:", result.error.issues);
    return null;
  } catch {
    console.warn("Server event was not valid JSON:", raw);
    return null;
  }
}