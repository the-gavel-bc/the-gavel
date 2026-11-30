"use client";
import { shrinkImage } from "@/frontend/features/media/shrink-image/shrink-image";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  removeAboutImageAction,
  saveAboutImageAction,
  type AboutImageResult,
} from "@/backend/site-information/about-image/about-image-actions";
import { Button } from "@/frontend/components/ui/button/button";
import { useFieldErrors } from "@/frontend/components/ui/field-errors/use-field-errors";
import { ABOUT_IMAGE_MAX_BYTES } from "@/shared/media/upload-limits/upload-limits";
import { IconButton } from "@/frontend/components/ui/icon-button/icon-button";
import { TrashIcon } from "@/frontend/components/ui/icons/icons";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
import { ReaderImage } from "@/frontend/components/reader-image/reader-image";
import styles from "./about-image-control.module.css";

const maxBytes = ABOUT_IMAGE_MAX_BYTES;
const accepted = ["image/jpeg", "image/png", "image/webp"];
const messages: Record<string, string> = {
  invalid_type: "Choose a JPEG, PNG or WebP image.",
  invalid_image: "That image could not be read. Try a different file.",
  too_large: "Choose an image of 5 MB or less.",
  forbidden: "Your administrator access no longer permits this change.",
};
const altProblem =
  "Describe the image in plain text, up to 240 characters, without < or >.";
// Same characters set_site_about_image refuses.
const isUsableAlt = (alt: string) =>
  Boolean(alt.trim()) && !/[<>\p{Cc}]/u.test(alt.trim());

export function AboutImageControl({
  image,
}: {
  image: { alt: string; url: string } | null;
}) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const fields = useFieldErrors();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [alt, setAlt] = useState(image?.alt ?? "");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState("");
  const busy = useRef(false);

  function showAltProblem() {
    setProblem("");
    setDone("");
    if (form.current) fields.show(form.current, { alt: altProblem });
  }

  // Ask for the description first, so nobody picks a photo only to have it
  // refused. The picker must open directly from the press.
  function choose(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (isUsableAlt(alt)) input.current?.click();
    else showAltProblem();
  }

  async function finish(
    call: () => Promise<AboutImageResult>,
    ok: string,
    failed: string,
  ) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setProblem("");
    setDone("");
    let result: AboutImageResult;
    try {
      result = await call();
    } catch {
      result = { ok: false, code: "unavailable" };
    }
    busy.current = false;
    setPending(false);
    if (result.ok) {
      setDone(ok);
      router.refresh();
    } else if (result.code === "invalid_input") showAltProblem();
    else setProblem(messages[result.code] ?? failed);
  }

  async function upload(chosen: File | undefined) {
    if (!chosen) return;
    if (!isUsableAlt(alt)) return showAltProblem();
    if (!accepted.includes(chosen.type))
      return setProblem(messages.invalid_type);
    // Server actions accept at most 4 MB, below this control's 5 MB cap.
    const prepared = await shrinkImage(chosen);
    if (!prepared.ok) return setProblem(messages.too_large);
    const file = prepared.file;
    if (file.size > maxBytes) return setProblem(messages.too_large);
    const data = new FormData();
    data.set("image", file);
    data.set("alt", alt);
    void finish(
      () => saveAboutImageAction(data),
      "Image saved.",
      "The image could not be saved. Try again.",
    );
  }

  async function remove() {
    if (
      !(await confirm({
        title: "Remove the About page image?",
        message: "The About page will no longer show an image.",
        confirmLabel: "Remove image",
        cancelLabel: "Keep image",
        danger: true,
      }))
    )
      return;
    void finish(
      async () => {
        const result = await removeAboutImageAction();
        if (result.ok) setAlt("");
        return result;
      },
      "Image removed.",
      "The image could not be removed. Try again.",
    );
  }

  return (
    <div className={styles.control}>
      {/* No class: the dashboard styles plain forms as cards, like the form above. */}
      <form
        ref={form}
        onSubmit={choose}
        noValidate
        aria-labelledby="about-image-title"
      >
        <h2 id="about-image-title" className={styles.heading}>
          About page image
        </h2>
        <p className={styles.hint}>
          Shown under the title on the About page. Write the description, then
          choose a JPEG, PNG or WebP up to 5 MB. It is resized to at most 1600
          px wide and saved immediately, separately from the form above. To
          change only the description, choose the image again.
        </p>
        {image && (
          <ReaderImage
            className={styles.preview}
            src={image.url}
            width={480}
            height={270}
            alt={image.alt}
          />
        )}
        <label>
          Image description (alt text)
          <input
            type="text"
            {...fields.input("alt")}
            value={alt}
            maxLength={240}
            disabled={pending}
            onChange={(event) => {
              setAlt(event.target.value);
              fields.clear("alt");
            }}
          />
        </label>
        {fields.messages}
        <input
          ref={input}
          className={styles.file}
          type="file"
          // The button below opens it, so it is not a second, unseen tab stop.
          tabIndex={-1}
          aria-label="About page image file"
          accept={accepted.join(",")}
          disabled={pending}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // Browsers fire no change event for the file already selected, so
            // clear it or a refused file could not be chosen again.
            event.target.value = "";
            void upload(chosen);
          }}
        />
        <div className={styles.actions}>
          <Button type="submit" disabled={pending}>
            {image ? "Replace image" : "Add image"}
          </Button>
          {image && (
            <IconButton
              variant="danger"
              disabled={pending}
              onClick={() => void remove()}
              label="Remove image"
              icon={<TrashIcon />}
            />
          )}
        </div>
        {pending && <p role="status">Updating image…</p>}
        {done && <p role="status">{done}</p>}
        {problem && <p role="alert">{problem}</p>}
        <noscript>Enable JavaScript to change the About page image.</noscript>
        {confirmDialog}
      </form>
    </div>
  );
}
