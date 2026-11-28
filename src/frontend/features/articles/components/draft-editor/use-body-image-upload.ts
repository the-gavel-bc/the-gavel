"use client";
import { useState } from "react";
import { shrinkImage } from "@/frontend/features/media/shrink-image/shrink-image";
import { requestArticleImageUpload } from "@/backend/media/media-actions/media-actions";
import { removeUnusedArticleImage } from "@/backend/media/media-removal/media-removal";
import { postReservedUpload } from "../article-media/post-reserved-upload";
import { uploadReservationMessage } from "../article-media/upload-reservation-message";
import type { selectedDraftImage } from "@/frontend/features/articles/draft-document/draft-image-node";

export type SelectedImage = NonNullable<ReturnType<typeof selectedDraftImage>>;

/** The upload sequence for body images: reserve, post, clean up, replace. */
export function useBodyImageUpload({
  articleId,
  disabled,
  editorReady,
  clearFileInput,
  applyReplacement,
}: {
  articleId: string;
  disabled: boolean;
  editorReady: boolean;
  clearFileInput: () => void;
  applyReplacement: (
    target: SelectedImage,
    uploaded: string,
    name: string,
  ) => boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [cleanupId, setCleanupId] = useState<string | null>(null);
  // Set while uploading a photo that replaces this image's photo.
  const [replacing, setReplacing] = useState<SelectedImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const locked = disabled || busy || !editorReady;
  const pendingUpload = Boolean(file || requestId || assetId || cleanupId);
  const inserting = pendingUpload && !replacing;

  async function cleanup(target: string) {
    // Retain this ID before awaiting cleanup so failure or a lost response remains retryable.
    setCleanupId(target);
    const result = await removeUnusedArticleImage(target);
    if (result.ok) {
      setCleanupId(null);
      setAssetId(null);
      setRequestId(null);
      setFile(null);
      setReplacing(null);
      clearFileInput();
      return true;
    }
    setError("Could not discard the upload. Retry cleanup.");
    return false;
  }

  // Shows an upload failure; during a replace the settings may be closed, so
  // the status line carries it too.
  function fail(message: string) {
    setError(message);
    if (replacing) setStatus(message);
  }

  async function upload(chosen: File | null = file) {
    if (!chosen || locked || assetId || cleanupId) return;
    setBusy(true);
    setError("");
    setStatus("Uploading image…");
    // Reuse the reservation after an uncertain upload instead of allocating another asset.
    const retryId = requestId ?? crypto.randomUUID();
    setRequestId(retryId);
    try {
      const prepared = await shrinkImage(chosen);
      if (!prepared.ok) {
        // Nothing was reserved for this attempt; keep any earlier reservation.
        setRequestId(requestId);
        fail("This image is too large to upload. Try a smaller photo.");
        return;
      }
      const reserved = await requestArticleImageUpload(articleId, retryId);
      if (!reserved.ok) {
        if (reserved.code !== "unavailable") setRequestId(null);
        fail(uploadReservationMessage(reserved.code));
        return;
      }
      const posted = await postReservedUpload({
        articleId,
        assetId: reserved.assetId,
        file: prepared.file,
        cleanup,
      });
      if (!posted.uploaded) {
        fail(posted.message);
        return;
      }
      setRequestId(null);
      if (replacing) {
        const swapped = applyReplacement(
          replacing,
          reserved.assetId,
          chosen.name,
        );
        setReplacing(null);
        if (swapped) {
          setFile(null);
          clearFileInput();
          setStatus("Image replaced. Save the draft to keep it.");
          return;
        }
        // The image moved or was removed meanwhile: offer the upload as new.
        setStatus("The original image changed. Insert this upload instead.");
      }
      setAssetId(reserved.assetId);
      if (!replacing) setStatus("Image ready to insert.");
    } catch {
      fail("Image upload could not be confirmed. Retry the same file.");
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    const target = cleanupId ?? assetId;
    if (!target || locked) return;
    setBusy(true);
    setError("");
    try {
      if (await cleanup(target)) setStatus("Upload discarded.");
    } catch {
      setError("Image cleanup could not be confirmed. Retry cleanup.");
    } finally {
      setBusy(false);
    }
  }

  return {
    file,
    setFile,
    requestId,
    assetId,
    setAssetId,
    cleanupId,
    replacing,
    setReplacing,
    busy,
    status,
    setStatus,
    error,
    setError,
    locked,
    pendingUpload,
    inserting,
    upload,
    discard,
  };
}
