"use client";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { Button } from "@/frontend/components/ui/button/button";
import { IconButton } from "@/frontend/components/ui/icon-button/icon-button";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloseIcon,
} from "@/frontend/components/ui/icons/icons";
import styles from "./draft-body-image-control.module.css";

export type ImageFields = { alt: string; caption: string; credit: string };

export function DraftBodyImageFields({
  prefix,
  fields,
  setFields,
  altInvalid,
}: {
  prefix: string;
  fields: ImageFields;
  setFields: Dispatch<SetStateAction<ImageFields>>;
  altInvalid: boolean;
}) {
  return (
    <div className={styles.fields}>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-alt`}>Alt text</label>
        <input
          id={`${prefix}-alt`}
          value={fields.alt}
          maxLength={240}
          aria-invalid={altInvalid || undefined}
          aria-describedby={`${prefix}-alt-hint`}
          onChange={(event) =>
            setFields((value) => ({ ...value, alt: event.target.value }))
          }
        />
        <span id={`${prefix}-alt-hint`} className={styles.hint}>
          Required. Describes the photo for screen readers.
        </span>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-caption`}>Caption (optional)</label>
        <input
          id={`${prefix}-caption`}
          value={fields.caption}
          maxLength={500}
          onChange={(event) =>
            setFields((value) => ({ ...value, caption: event.target.value }))
          }
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${prefix}-credit`}>Credit (optional)</label>
        <input
          id={`${prefix}-credit`}
          value={fields.credit}
          maxLength={240}
          placeholder="Photographer or source"
          onChange={(event) =>
            setFields((value) => ({ ...value, credit: event.target.value }))
          }
        />
      </div>
    </div>
  );
}

/** Settings for the selected body image, positioned by the owner via the ref. */
export function DraftBodyImageSettings({
  panelRef,
  selected,
  fields,
  setFields,
  altInvalid,
  locked,
  replacing,
  busy,
  error,
  canMoveUp,
  canMoveDown,
  onClose,
  onSave,
  onReplace,
  onMove,
  onRemove,
}: {
  panelRef: RefObject<HTMLDivElement | null>;
  selected: { attrs: { name?: string | null } };
  fields: ImageFields;
  setFields: Dispatch<SetStateAction<ImageFields>>;
  altInvalid: boolean;
  locked: boolean;
  replacing: boolean;
  busy: boolean;
  error: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onClose: () => void;
  onSave: () => void;
  onReplace: () => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Image settings"
      className={styles.popover}
      onFocusCapture={(event) =>
        (event.target as HTMLElement).scrollIntoView?.({ block: "nearest" })
      }
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className={styles.popoverHead}>
        <p className={styles.title}>
          {selected.attrs.name || "Image settings"}
        </p>
        <IconButton
          variant="secondary"
          label="Close image settings"
          icon={<CloseIcon />}
          onClick={onClose}
        />
      </div>
      <fieldset disabled={locked} className={styles.plain}>
        <DraftBodyImageFields
          prefix="selected-image"
          fields={fields}
          setFields={setFields}
          altInvalid={altInvalid}
        />
        <div className={styles.actions}>
          <Button type="button" onClick={onSave}>
            Save image details
          </Button>
          <Button type="button" variant="secondary" onClick={onReplace}>
            {replacing && busy ? "Replacing…" : "Replace image"}
          </Button>
          <IconButton
            variant="secondary"
            label="Move up"
            icon={<ArrowUpIcon />}
            disabled={!canMoveUp}
            onClick={() => onMove(-1)}
          />
          <IconButton
            variant="secondary"
            label="Move down"
            icon={<ArrowDownIcon />}
            disabled={!canMoveDown}
            onClick={() => onMove(1)}
          />
          <Button type="button" variant="danger" onClick={onRemove}>
            Remove image
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </div>
  );
}
