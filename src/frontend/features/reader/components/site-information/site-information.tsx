import type { ReactNode } from "react";
import Link from "next/link";
import type { PublicSiteInformation } from "@/shared/reader/site-navigation/site-navigation";
import illustration from "@/frontend/assets/brand/letters-illustration.jpg";
import { ReaderImage } from "@/frontend/components/reader-image/reader-image";
import { StayConnected } from "@/frontend/components/site/social-links/social-links";
import styles from "./site-information.module.css";
export function SiteInformationPage({
  page,
  information,
  aboutImage = null,
  children,
}: {
  page: "about" | "submission";
  information: PublicSiteInformation | null;
  aboutImage?: { alt: string; url: string } | null;
  /** The contact form on How to Submit. It works even if the copy cannot load. */
  children?: ReactNode;
}) {
  // Null fields are unset copy; a null projection means the read failed.
  const about = page === "about";
  const title = about ? "About The Gavel" : "How to Submit";
  const text = about
    ? information?.mission
    : information?.submissionInstructions;
  // Live-site wording for the letters page.
  const heading = about
    ? "Our mission"
    : "How to Submit to The Gavel’s Letter to the Editor";
  const href = about ? "/about" : "/letters/how-to-submit";
  const copy =
    information === null ? (
      <section
        className={styles.unavailable}
        aria-labelledby="information-unavailable"
      >
        <h2 id="information-unavailable">
          Information temporarily unavailable
        </h2>
        <p>Please try again in a moment.</p>
        <Link href={href} prefetch={false}>
          Try again
        </Link>
      </section>
    ) : (
      // The letter form introduces itself when instructions are unset.
      (about || text?.trim()) && (
        <section aria-labelledby="information-copy">
          <h2 id="information-copy">{heading}</h2>
          {text?.trim() ? (
            text
              .split(/\n[\t ]*\n/u)
              .filter((paragraph) => paragraph.trim())
              .map((paragraph, index) => (
                <p className={styles.prose} key={index}>
                  {paragraph}
                </p>
              ))
          ) : (
            <p>Our mission statement is not available yet.</p>
          )}
        </section>
      )
    );
  const navigation = (
    <nav aria-label="Publication information">
      <Link prefetch={false} href={about ? "/letters/how-to-submit" : "/about"}>
        {about ? "How to Submit" : "About The Gavel"}
      </Link>
      <Link prefetch={false} href="/">
        Home
      </Link>
    </nav>
  );
  return (
    <article
      className={about ? styles.page : `${styles.page} ${styles.letters}`}
    >
      {about ? (
        <>
          <h1>{title}</h1>
          <div className={styles.aboutLayout}>
            {copy}
            <div className={styles.aboutAside}>
              {aboutImage && (
                <ReaderImage
                  className={styles.aboutImage}
                  src={aboutImage.url}
                  width={1600}
                  height={900}
                  alt={aboutImage.alt}
                  decoding="async"
                />
              )}
              <StayConnected
                information={information ?? undefined}
                variant="panel"
              />
            </div>
            {navigation}
          </div>
        </>
      ) : (
        <>
          <div className={styles.banner}>
            <h1>{title}</h1>
          </div>
          {/* Plain img: next/image adds an inline style the CSP blocks. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={styles.illustration}
            src={illustration.src}
            width={illustration.width}
            height={illustration.height}
            alt="A laptop showing a letter that begins “Dear @BCgavel”"
          />
          {copy}
          {children}
          {navigation}
        </>
      )}
    </article>
  );
}
