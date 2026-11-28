"use client";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Editor } from "@tiptap/core";
import { Button } from "@/frontend/components/ui/button/button";
import {
  hasValidDraftImageText,
  type DraftFailure,
} from "@/shared/articles/draft-contract/draft-contract";
import {
  insertDraftImage,
  moveSelectedImage,
  selectedDraftImage,
} from "@/frontend/features/articles/draft-document/draft-image-node";
import {
  DraftBodyImageFields,
  DraftBodyImageSettings,
  type ImageFields,
} from "./draft-body-image-settings";
import { useBodyImageUpload } from "./use-body-image-upload";
import styles from "./draft-body-image-control.module.css";

/** The toolbar's image button opens this control's file picker. */
export const BODY_IMAGE_FILE_ID = "body-image-file";

type Selected = NonNullable<ReturnType<typeof selectedDraftImage>>;
type Fields = ImageFields;
const EMPTY: Fields = { alt: "", caption: "", credit: "" };
const TEXT_ERROR =
  "Enter alt text (up to 240 characters), and a caption (up to 500) and credit (up to 240) if you want them. Remove control characters.";

// File names can carry characters the stored document refuses; keep a safe,
// bounded label, or none, rather than block the upload.
export function safeName(name: string) {
  // Cut by code points, never inside a surrogate pair: the stored document
  // refuses a lone surrogate and every later save would fail.
  const cleaned = Array.from(
    name.replace(/[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/g, "").trim(),
  )
    .slice(0, 200)
    .join("")
    .trim();
  return cleaned || null;
}

export function DraftBodyImageControl({
  articleId,
  editor,
  disabled,
  onError,
  onDirtyChange,
}: {
  articleId: string;
  editor: Editor | null;
  disabled: boolean;
  onError: (failure: DraftFailure) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const { confirm, confirmDialog } = useConfirm();
  // True only while the Replace button opens the picker. Any other opening
  // (the toolbar's Insert image) clears a replace left over from a cancelled
  // picker, which fires no change event.
  const replaceClick = useRef(false);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [dismissed, setDismissed] = useState(false);
  function clearFileInput() {
    if (fileInput.current) fileInput.current.value = "";
  }
  const {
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
  } = useBodyImageUpload({
    articleId,
    disabled,
    editorReady: Boolean(editor),
    clearFileInput,
    applyReplacement,
  });
  const uploading = useRef(false);
  useEffect(() => {
    uploading.current = inserting;
  }, [inserting]);
  useEffect(
    () => onDirtyChange?.(pendingUpload),
    [pendingUpload, onDirtyChange],
  );

  // Follow the editor selection: selecting an image opens its settings with
  // its current text, unless a new image's text is being filled in.
  useEffect(() => {
    if (!editor || typeof editor.on !== "function") return;
    const sync = () => {
      const next = selectedDraftImage(editor);
      setSelected((previous) => {
        if (next && previous?.pos !== next.pos) setDismissed(false);
        return next;
      });
      if (next && !uploading.current)
        setFields({
          alt: next.attrs.alt ?? "",
          caption: next.attrs.caption ?? "",
          credit: next.attrs.credit ?? "",
        });
    };
    sync();
    editor.on("selectionUpdate", sync);
    return () => {
      editor.off("selectionUpdate", sync);
    };
  }, [editor]);

  const settingsOpen = Boolean(selected && !dismissed && !inserting);
  // Place the settings just under the selected placeholder. Positions are set
  // through the DOM, not a style attribute, which the CSP forbids.
  const place = useCallback(() => {
    const panel = popover.current;
    if (!panel || !editor || !selected) return;
    // Phones show the settings as a sheet along the bottom (see the CSS).
    if (window.matchMedia?.("(max-width: 40rem)").matches) {
      panel.style.left = "";
      panel.style.top = "";
      return;
    }
    const chip = editor.view.nodeDOM(selected.pos);
    if (!(chip instanceof HTMLElement)) return;
    const rect = chip.getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8),
    );
    // Below the placeholder, moved up when it would run off the screen.
    const top = Math.max(
      8,
      Math.min(rect.bottom + 6, window.innerHeight - panel.offsetHeight - 8),
    );
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }, [editor, selected]);
  useLayoutEffect(() => {
    if (!settingsOpen) return;
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [settingsOpen, place]);

  // Escape closes the settings even while focus is still in the editor, where
  // it stays when an image is selected.
  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setDismissed(true);
        setError("");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [settingsOpen, setError]);

  function closeSettings() {
    setDismissed(true);
    setError("");
    editor?.commands.focus(undefined, { scrollIntoView: false });
  }

  function report() {
    setError(TEXT_ERROR);
    onError({
      ok: false,
      code: "invalid_input",
      fieldErrors: { content: "Correct the body image text before saving." },
    });
  }
  function checkedFields() {
    const alt = fields.alt.trim();
    const caption = fields.caption.trim() || null;
    const credit = fields.credit.trim() || null;
    return hasValidDraftImageText(alt, caption, true, credit)
      ? { alt, caption, credit }
      : null;
  }

  // Swaps the photo of the image being replaced, keeping its text.
  function applyReplacement(target: Selected, uploaded: string, name: string) {
    if (!editor) return false;
    const node = editor.state.doc.nodeAt(target.pos);
    if (
      node?.type.name !== "image" ||
      node.attrs.assetId !== target.attrs.assetId
    )
      return false;
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(target.pos, undefined, {
        ...node.attrs,
        assetId: uploaded,
        name: safeName(name),
      }),
    );
    return true;
  }

  function insert() {
    if (!editor || !assetId || locked) return;
    const text = checkedFields();
    if (!text) return report();
    const inserted = insertDraftImage(editor, {
      assetId,
      ...text,
      name: file ? safeName(file.name) : null,
    });
    if (!inserted) {
      setError(
        "Image could not be inserted. Try another location in the body.",
      );
      return;
    }
    setAssetId(null);
    setFile(null);
    setFields(EMPTY);
    setError("");
    if (fileInput.current) fileInput.current.value = "";
    setStatus("Image inserted. Save the draft to keep it.");
  }

  function saveDetails() {
    if (!editor || !selected || locked) return;
    const text = checkedFields();
    if (!text) return report();
    editor.commands.updateAttributes("image", text);
    setStatus("Image details updated. Save the draft to keep them.");
    closeSettings();
  }

  async function remove() {
    if (
      !(await confirm({
        title: "Remove this image from the body?",
        message: "Save the draft to keep this change.",
        confirmLabel: "Remove image",
        cancelLabel: "Keep",
        danger: true,
      }))
    )
      return;
    editor
      ?.chain()
      .focus(undefined, { scrollIntoView: false })
      .deleteSelection()
      .run();
    setStatus(
      "Image removed from the body. Save the draft to keep this change.",
    );
  }

  const altInvalid = Boolean(error) && !fields.alt.trim();

  return (
    <>
      {/* Outside any hidden panel: some browsers will not open a picker inside display: none. */}
      <label htmlFor={BODY_IMAGE_FILE_ID} className={styles.srOnly}>
        Body image file
      </label>
      <input
        id={BODY_IMAGE_FILE_ID}
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className={styles.srOnly}
        tabIndex={-1}
        disabled={
          disabled || locked || Boolean(assetId || cleanupId || requestId)
        }
        onClick={() => {
          if (!replaceClick.current) setReplacing(null);
        }}
        onChange={(event) => {
          const chosen = event.target.files?.[0] ?? null;
          setFile(chosen);
          setError("");
          // Upload at once; the text can be typed meanwhile.
          if (chosen) void upload(chosen);
          else setReplacing(null);
        }}
      />
      {/* A new image: upload progress, its text, then Insert. */}
      <fieldset
        disabled={disabled}
        aria-label="New body image"
        className={styles.panel}
        hidden={!inserting}
      >
        <p className={styles.title}>New image: {file?.name ?? "upload"}</p>
        {inserting && (
          <DraftBodyImageFields
            prefix="body-image"
            fields={fields}
            setFields={setFields}
            altInvalid={altInvalid}
          />
        )}
        <div className={styles.actions}>
          {file && !assetId && !busy && !cleanupId && (
            <Button
              type="button"
              disabled={locked}
              onClick={() => void upload()}
            >
              Retry upload
            </Button>
          )}
          <Button type="button" disabled={locked || !assetId} onClick={insert}>
            Insert body image
          </Button>
          {(assetId || cleanupId) && (
            <Button
              type="button"
              variant="danger"
              disabled={locked}
              onClick={async () => {
                if (
                  await confirm({
                    title: "Discard this upload?",
                    message:
                      "The uploaded image is removed. This cannot be undone.",
                    confirmLabel: "Discard upload",
                    cancelLabel: "Keep",
                    danger: true,
                  })
                )
                  void discard();
              }}
            >
              Discard upload
            </Button>
          )}
          {file && !assetId && !busy && !cleanupId && !requestId && (
            <Button
              type="button"
              variant="secondary"
              disabled={locked}
              onClick={() => {
                setFile(null);
                setError("");
                if (fileInput.current) fileInput.current.value = "";
              }}
            >
              Cancel
            </Button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </fieldset>
      {/* Settings for the selected image, shown beside it. */}
      {settingsOpen && selected && (
        <DraftBodyImageSettings
          panelRef={popover}
          selected={selected}
          fields={fields}
          setFields={setFields}
          altInvalid={altInvalid}
          locked={locked}
          replacing={Boolean(replacing)}
          busy={busy}
          error={error}
          canMoveUp={selected.index > 0}
          canMoveDown={selected.index < selected.siblings - 1}
          onClose={closeSettings}
          onSave={saveDetails}
          onReplace={() => {
            replaceClick.current = true;
            setReplacing(selected);
            fileInput.current?.click();
            replaceClick.current = false;
          }}
          onMove={(direction) => editor && moveSelectedImage(editor, direction)}
          onRemove={() => void remove()}
        />
      )}
      <p role="status" className={styles.status}>
        {status}
      </p>
      {/* Tells screen-reader users the settings opened: focus stays in the body. */}
      <p role="status" className={styles.srOnly}>
        {settingsOpen
          ? "Image settings open. Press Tab to edit them, or Escape to close."
          : ""}
      </p>
      {confirmDialog}
    </>
  );
}
