/** Convert an unknown thrown value into useful user-facing text. */
export function formatError(error: unknown): string {
  if (error instanceof Error) return error.message;

  if (typeof error === "object" && error !== null) {
    if ("message" in error) {
      const message = (error as { message?: unknown }).message;
      if (message !== error) return formatError(message);
    }

    try {
      const serialized = JSON.stringify(error);
      if (serialized) return serialized;
    } catch {
      // Fall through to a stable message for circular or hostile objects.
    }
    return "Unknown error";
  }

  return String(error);
}
