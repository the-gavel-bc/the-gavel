"use client";

import { useRef, useState } from "react";
import {
  moderateProfileAction,
  readProfileModerationAction,
} from "@/backend/profiles/profile-moderation/profile-moderation-actions";
import styles from "./admin-members.module.css";
import { Button } from "@/frontend/components/ui/button/button";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";

type ProfileSettings = NonNullable<
  Awaited<ReturnType<typeof readProfileModerationAction>>
>;
type Command = Parameters<typeof moderateProfileAction>[0];

export function ProfileModeration({
  userId,
  name,
}: {
  userId: string;
  /** Who the profile belongs to, named in the confirmation. */
  name: string;
}) {
  const { confirm, confirmDialog } = useConfirm();
  const [settings, setSettings] = useState<ProfileSettings | null>(null);
  const [hidden, setHidden] = useState(false);
  const [clearBiography, setClearBiography] = useState(false);
  const [resetDisplayName, setResetDisplayName] = useState(false);
  const [pending, setPending] = useState<Command | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState(false);
  const inFlight = useRef(false);

  async function load() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const result = await readProfileModerationAction(userId).catch(() => null);
    setSettings(result);
    if (result) setHidden(result.hidden);
    else setError("Profile settings could not be loaded.");
    setBusy(false);
    inFlight.current = false;
  }

  async function save() {
    if (!settings || inFlight.current) return;
    // Clearing a biography or resetting a name cannot be undone. A retry of an
    // earlier attempt was already confirmed and must keep its request ID.
    if (
      !pending &&
      (clearBiography || resetDisplayName) &&
      !(await confirm({
        title: "Apply these profile changes?",
        message: `${[
          clearBiography ? "The biography will be cleared" : "",
          resetDisplayName ? "The display name will be reset" : "",
        ]
          .filter(Boolean)
          .join(" and ")} for ${name}. This cannot be undone.`,
        confirmLabel: "Apply changes",
        cancelLabel: "Cancel",
        danger: true,
      }))
    )
      return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setUpdated(false);
    const command = pending ?? {
      userId,
      expectedVersion: settings.version,
      requestId: crypto.randomUUID(),
      hidden,
      clearBiography,
      resetDisplayName,
    };
    const result = await moderateProfileAction(command).catch(
      () => ({ ok: false, code: "unavailable" }) as const,
    );
    setPending(!result.ok && result.code === "unavailable" ? command : null);
    if (result.ok) {
      setSettings({ version: result.version, hidden: result.hidden });
      setClearBiography(false);
      setResetDisplayName(false);
      setUpdated(true);
    } else if (result.code === "conflict") {
      setSettings(null);
      setError(
        "This profile changed. Reload its settings and review your choices.",
      );
    } else {
      setError("Profile moderation could not be saved.");
    }
    setBusy(false);
    inFlight.current = false;
  }

  return (
    <details
      className={styles.moderation}
      onToggle={(event) => {
        if (event.currentTarget.open && !settings && !error) void load();
      }}
    >
      <summary>Moderate public profile</summary>
      {settings ? (
        <fieldset disabled={busy}>
          <legend className={styles.visuallyHidden}>
            Profile visibility and public details
          </legend>
          <label>
            <input
              type="checkbox"
              checked={hidden}
              disabled={Boolean(pending)}
              onChange={(event) => setHidden(event.target.checked)}
            />
            Hide public author page
          </label>
          <label>
            <input
              type="checkbox"
              checked={clearBiography}
              disabled={Boolean(pending)}
              onChange={(event) => setClearBiography(event.target.checked)}
            />
            Clear biography (cannot be undone)
          </label>
          <label>
            <input
              type="checkbox"
              checked={resetDisplayName}
              disabled={Boolean(pending)}
              onChange={(event) => setResetDisplayName(event.target.checked)}
            />
            Reset display name to Gavel contributor (cannot be undone)
          </label>
          <Button onClick={() => void save()}>
            {pending ? "Retry profile update" : "Save profile settings"}
          </Button>
        </fieldset>
      ) : error ? (
        <Button disabled={busy} variant="secondary" onClick={() => void load()}>
          Reload profile settings
        </Button>
      ) : (
        <p role="status">Loading profile settings…</p>
      )}
      {error && <p role="alert">{error}</p>}
      {updated && <p role="status">Public profile settings saved.</p>}
      {confirmDialog}
    </details>
  );
}
