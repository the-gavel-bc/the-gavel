/**
 * Decodes the base64url + JSON envelope shared by every keyset cursor.
 * Returns the plain object, or null for anything that is not a canonical
 * encoding of one. Callers check their own fields and pass their own length cap.
 */
export function decodeCursorEnvelope(
  value: unknown,
  maxLength: number,
): Record<string, unknown> | null {
  if (
    typeof value !== "string" ||
    !value.length ||
    value.length > maxLength ||
    !/^[A-Za-z0-9_-]+$/u.test(value)
  )
    return null;
  try {
    const bytes = Buffer.from(value, "base64url");
    const raw = bytes.toString("utf8");
    // Canonical encoding only, and valid UTF-8 (no replacement characters).
    if (
      bytes.toString("base64url") !== value ||
      !Buffer.from(raw, "utf8").equals(bytes)
    )
      return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
