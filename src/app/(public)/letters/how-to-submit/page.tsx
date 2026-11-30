import { randomUUID } from "node:crypto";
import { publicPageMetadata } from "@/backend/reader/public-metadata/public-metadata";
import type { Metadata } from "next";
import { getPublicSiteNavigationForRequest } from "@/backend/public-site/public-site-navigation/public-site-navigation";
import { ReaderMessageForm } from "@/frontend/features/reader-messages/components/reader-message-form/reader-message-form";
import { SiteInformationPage } from "@/frontend/features/reader/components/site-information/site-information";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const result = await getPublicSiteNavigationForRequest();
  // The form works without stored instructions, so the page is always listed.
  const instructions =
    result.kind === "ok" ? result.information.submissionInstructions : null;
  return publicPageMetadata({
    title: "How to Submit",
    path: "/letters/how-to-submit",
    description:
      instructions?.trim() ||
      "Send The Gavel a Letter to the Editor, a question, feedback or a correction request.",
  });
}
export default async function SubmissionPage() {
  const result = await getPublicSiteNavigationForRequest();
  const information = result.kind === "ok" ? result.information : null;
  return (
    <SiteInformationPage page="submission" information={information}>
      <ReaderMessageForm
        requestId={randomUUID()}
        contactEmail={information?.contactEmail ?? null}
      />
    </SiteInformationPage>
  );
}
