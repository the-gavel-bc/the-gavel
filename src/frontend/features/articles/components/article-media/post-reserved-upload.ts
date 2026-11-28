import { UPLOAD_RATE_LIMITED_MESSAGE } from "./upload-reservation-message";

export type PostedUpload =
  { uploaded: true } | { uploaded: false; message: string };

const UNCONFIRMED = "Image upload could not be confirmed. Retry the same file.";

/**
 * Sends the file to its reserved asset and maps the outcome to a user-facing
 * result. A 4xx means the reservation is dead, so `cleanup` (owned by the
 * caller, which also tracks its own state) must discard it; it returns true
 * when the reservation was removed.
 */
export async function postReservedUpload({
  articleId,
  assetId,
  file,
  cleanup,
}: {
  articleId: string;
  assetId: string;
  file: File;
  cleanup: (assetId: string) => Promise<boolean>;
}): Promise<PostedUpload> {
  try {
    const body = new FormData();
    body.set("file", file);
    const response = await fetch(
      `/api/articles/${articleId}/media/${assetId}`,
      { method: "POST", body },
    );
    // A platform error page is not JSON; read it as nothing so the status
    // below still decides what happens (including cleanup of the reservation).
    const result: unknown = await response.json().catch(() => null);
    if (response.status === 429)
      return { uploaded: false, message: UPLOAD_RATE_LIMITED_MESSAGE };
    if (response.status >= 400 && response.status < 500) {
      const removed = await cleanup(assetId);
      return {
        uploaded: false,
        message: !removed
          ? "Upload rejected. Cleanup failed; retry cleanup before choosing another file."
          : response.status === 400 || response.status === 413
            ? "Choose a valid JPEG, PNG or WebP image within the size and dimension limits."
            : "This upload cannot continue. Choose a new file or refresh your access.",
      };
    }
    if (
      !response.ok ||
      !result ||
      typeof result !== "object" ||
      !("ok" in result) ||
      result.ok !== true
    )
      return { uploaded: false, message: UNCONFIRMED };
    return { uploaded: true };
  } catch {
    return { uploaded: false, message: UNCONFIRMED };
  }
}
