import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { listReaderMessages } from "@/backend/reader-messages/reader-inbox/reader-inbox";
import { ReaderInbox } from "@/frontend/features/reader-messages/components/reader-inbox/reader-inbox";

export const metadata = { title: "Reader inbox" };

export default async function ReaderInboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { state, cursor, deleted } = await searchParams;
  const closed = state === "closed";
  let page;
  try {
    page = await listReaderMessages({ closed, cursor });
  } catch (error) {
    unstable_rethrow(error);
    return (
      <>
        <h1>Reader inbox</h1>
        <p role="alert">Unable to load the reader inbox. Try again.</p>
        <Link
          href={closed ? "/dashboard/inbox?state=closed" : "/dashboard/inbox"}
          prefetch={false}
        >
          Newest messages
        </Link>
      </>
    );
  }
  return (
    <>
      <h1>Reader inbox</h1>
      {deleted === "1" && <p role="status">Message deleted.</p>}
      <ReaderInbox
        page={page}
        closed={closed}
        continued={cursor !== undefined}
      />
    </>
  );
}
