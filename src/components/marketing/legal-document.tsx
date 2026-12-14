import type * as React from "react";
import { Container } from "@/components/shared/container";
import { PageHeader } from "@/components/shared/page-header";
import { cn } from "@/lib/utils";
import { DraftNotice } from "./draft-notice";

export interface LegalSection {
  /** Anchor id (kebab-case). */
  id: string;
  title: string;
  body: React.ReactNode;
}

/** Text styles for legal and company copy (paragraphs, lists, links). */
export const PROSE_CLASS =
  "space-y-3 text-foreground/90 [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-2 [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5";

/**
 * A policy page (terms, privacy, refunds, shipping): the draft notice while
 * the pages are not yet reviewed, a table of contents and numbered sections
 * with anchors.
 */
export function LegalDocument({
  title,
  description,
  sections,
  reviewed,
  children,
}: {
  title: string;
  description: React.ReactNode;
  sections: LegalSection[];
  /**
   * `legal.reviewed` from the settings (§28): the draft notice shows only while
   * it is false. Pass false when the settings could not be read.
   */
  reviewed: boolean;
  /** Content after the sections (contact details). */
  children?: React.ReactNode;
}) {
  return (
    <Container size="md" className="py-8 md:py-12">
      <PageHeader title={title} description={description} />
      {reviewed ? null : <DraftNotice className="mb-8" />}
      <nav aria-label="On this page" className="mb-10 rounded-lg border bg-card p-4 shadow-2xs">
        <p className="type-overline text-muted-foreground">On this page</p>
        <ol className="mt-2 grid list-decimal gap-x-8 gap-y-1.5 pl-5 sm:grid-cols-2">
          {sections.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`} className="text-foreground/80 underline-offset-2 hover:text-foreground hover:underline">
                {section.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="space-y-10">
        {sections.map((section, index) => (
          <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-24">
            <h2 id={`${section.id}-title`} className="type-title-3 text-foreground">
              {index + 1}. {section.title}
            </h2>
            <div className={cn("mt-3", PROSE_CLASS)}>{section.body}</div>
          </section>
        ))}
      </div>
      {children ? <div className="mt-12">{children}</div> : null}
    </Container>
  );
}
