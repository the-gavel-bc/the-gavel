import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { getReaderMessage } from "@/backend/reader-messages/reader-inbox/reader-inbox";
import { ReaderMessageView } from "@/frontend/features/reader-messages/components/reader-message/reader-message-view";

// Not the subject: a reader's words stay out of titles and browser history.
export const metadata = { title: "Reader message" };

export default async function ReaderMessagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let found;
  try {
    found = await getReaderMessage(id);
  } catch (error) {
    unstable_rethrow(error);
    return (
      <>
        <h1>Reader message</h1>
        <p role="alert">Unable to load this message. Try again.</p>
        <Link href={`/dashboard/inbox/${id}`} prefetch={false}>
          Try again
        </Link>
      </>
    );
  }
  if (!found) notFound();
  return <ReaderMessageView {...found} />;
}
