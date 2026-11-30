import styles from "./reader-message-form.module.css";

// The owner approved the letter wording and the deletion times on 2026-11-30.
// DRAFT: the rest of the privacy notice still needs approval, and any Boston
// College privacy and records rules must be confirmed, before the form
// launches. Keep the times in step with delete_expired_reader_messages.
export function ReaderMessageNotices() {
  return (
    <div className={styles.notices}>
      <h3>If you are sending a Letter to the Editor</h3>
      <p>
        By sending a letter, you agree that The Gavel may edit it and publish it
        with your name. We will not publish your email address. Sending a letter
        does not guarantee that we will publish it.
      </p>
      <h3>How we use your information</h3>
      <p>
        We save your name, email address and message so we can read it, reply to
        you and consider letters for publication. Only The Gavel’s editors and
        administrators can read it in our inbox. We delete it from the inbox 90
        days after we mark it as finished, or one year after it arrives if we
        have not. Backup copies are kept until those backups expire. Letters we
        publish stay on our site.
      </p>
    </div>
  );
}
