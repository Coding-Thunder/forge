import { describe, expect, it } from "vitest";
import { jobCtaState, type JobCtaViewer } from "@/components/marketplace/job-cta-state";
import {
  jobsCompletedLabel,
  lastActiveLabel,
  locationLabel,
  proposalCountLabel,
  ratingSummaryLabel,
  ratingValueLabel,
} from "@/components/marketplace/labels";
import { hrefWithParams } from "@/components/marketplace/search-href";
import { canViewJob, type JobAccessSubject } from "@/server/services/marketplace/jobs";
import {
  clientDisplayName,
  EXCERPT_LENGTH,
  excerptOf,
  isSafeExternalUrl,
  isSafeFileUrl,
  lastActiveBucket,
  safeImageUrl,
  textOrNull,
  weightedRating,
} from "@/server/services/marketplace/mappers";
import type { JobDetailDTO, JobViewerStateDTO } from "@/server/services/marketplace/types";

describe("excerptOf", () => {
  it("keeps short text as one line", () => {
    expect(excerptOf("  Build a\n\nbooking   dashboard  ")).toBe("Build a booking dashboard");
  });

  it("cuts long text at a word boundary with an ellipsis", () => {
    const text = `${"word ".repeat(80)}end`;
    const excerpt = excerptOf(text);
    expect(excerpt.length).toBeLessThanOrEqual(EXCERPT_LENGTH + 1);
    expect(excerpt.endsWith("word…")).toBe(true);
    expect(excerpt).not.toContain("  ");
  });

  it("cuts a very long word hard", () => {
    const excerpt = excerptOf("x".repeat(400), 50);
    expect(excerpt).toBe(`${"x".repeat(50)}…`);
  });

  it("drops trailing punctuation before the ellipsis", () => {
    expect(excerptOf("alpha beta, gamma delta", 12)).toBe("alpha beta…");
  });

  it("runs list items on after their lead line instead of showing the markers", () => {
    const text = [
      "We need a brand identity for our tea company.",
      "What you'll work on:\n- Discovery workshop about the brand\n- Three logo concepts",
      "Deliverables:\n• Logo files\n* A short brand guide",
      "Thanks for reading.",
    ].join("\n\n");
    expect(excerptOf(text, 400)).toBe(
      "We need a brand identity for our tea company. What you'll work on: Discovery workshop about the brand; Three logo concepts. Deliverables: Logo files; A short brand guide. Thanks for reading.",
    );
    expect(excerptOf("- Logo\n- Colours\n\nMore later.")).toBe("Logo; Colours. More later.");
    // A line right under an item continues it, and a dash with no space after it is no marker.
    expect(excerptOf("Scope:\n- Review contracts that\n  arrive weekly\n- Flag risky clauses")).toBe(
      "Scope: Review contracts that arrive weekly; Flag risky clauses",
    );
    expect(excerptOf("Discount:\n-5% for early payment")).toBe("Discount: -5% for early payment");
  });

  it("adds a colon after a lead line without one, and no second mark after an item that ends in punctuation", () => {
    expect(excerptOf("Requirements\n\n- 3 years of React\n- Good English")).toBe("Requirements: 3 years of React; Good English");
    expect(excerptOf("Scope:\n- Review contracts.\n- Flag risky clauses,\n- Summarise\n\nThanks.")).toBe(
      "Scope: Review contracts. Flag risky clauses, Summarise. Thanks.",
    );
    expect(excerptOf("We need help.\n- Logo\n- Colours")).toBe("We need help. Logo; Colours");
    expect(excerptOf("- Design:\n  - Logo\n  - Colours\n- Copy")).toBe("Design: Logo; Colours; Copy");
  });
});

describe("small mappers", () => {
  it("prefers the company name for clients", () => {
    expect(clientDisplayName("Saffron Labs", "Priya Raman")).toBe("Saffron Labs");
    expect(clientDisplayName("  ", "Priya Raman")).toBe("Priya Raman");
    expect(clientDisplayName(null, "Priya Raman")).toBe("Priya Raman");
  });

  it("turns empty text into null", () => {
    expect(textOrNull("  India ")).toBe("India");
    expect(textOrNull("")).toBeNull();
    expect(textOrNull(undefined)).toBeNull();
  });

  it("buckets the last activity", () => {
    const now = new Date("2026-12-14T12:00:00.000Z");
    const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    expect(lastActiveBucket(ago(0.5), now)).toBe("TODAY");
    expect(lastActiveBucket(ago(3), now)).toBe("THIS_WEEK");
    expect(lastActiveBucket(ago(20), now)).toBe("THIS_MONTH");
    expect(lastActiveBucket(ago(90), now)).toBe("EARLIER");
    expect(lastActiveBucket(null, now)).toBeNull();
    expect(lastActiveBucket("not a date", now)).toBeNull();
  });

  it("weights ratings by how many reviews back them", () => {
    expect(weightedRating(0, 0)).toBe(0);
    expect(weightedRating(5, 1)).toBeLessThan(weightedRating(4.8, 40));
    expect(weightedRating(4.5, 10)).toBeCloseTo(3);
  });

  it("allows only safe URLs", () => {
    expect(isSafeFileUrl("/api/files/private/jobs/a.pdf")).toBe(true);
    expect(isSafeFileUrl("https://cdn.example.com/a.pdf")).toBe(true);
    expect(isSafeFileUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeFileUrl("http://example.com/a.pdf")).toBe(false);
    expect(safeImageUrl("/api/files/public/avatars/a.webp")).toBe("/api/files/public/avatars/a.webp");
    expect(safeImageUrl("https://images.example.com/a.png")).toBe("https://images.example.com/a.png");
    expect(safeImageUrl("//evil.example.com/a.png")).toBeNull();
    expect(safeImageUrl("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(safeImageUrl(null)).toBeNull();
    expect(isSafeExternalUrl("https://github.com/someone")).toBe(true);
    expect(isSafeExternalUrl("http://example.com")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl(null)).toBe(false);
  });
});

describe("display labels", () => {
  it("formats counts and places", () => {
    expect(proposalCountLabel(0)).toBe("No proposals yet");
    expect(proposalCountLabel(1)).toBe("1 proposal");
    expect(proposalCountLabel(1200)).toBe("1,200 proposals");
    expect(locationLabel("Pune", "India")).toBe("Pune, India");
    expect(locationLabel(null, "India")).toBe("India");
    expect(locationLabel(" ", "")).toBeNull();
    expect(lastActiveLabel("THIS_WEEK")).toBe("Active this week");
    expect(lastActiveLabel(null)).toBeNull();
    expect(ratingSummaryLabel(4.86, 23)).toBe("4.9 out of 5 from 23 reviews");
    expect(ratingSummaryLabel(0, 0)).toBe("No reviews yet");
    // Always one decimal, so "5.0" and "4.7" line up in a list.
    expect(ratingValueLabel(5)).toBe("5.0");
    expect(ratingValueLabel(2)).toBe("2.0");
    expect(ratingValueLabel(4.66)).toBe("4.7");
    expect(jobsCompletedLabel(0)).toBeNull();
    expect(jobsCompletedLabel(3)).toBe("3 jobs completed");
  });

  it("builds hrefs that keep the current filters", () => {
    expect(hrefWithParams("/jobs", { q: "react", page: "4", skills: ["a", "b"] }, { page: "2" })).toBe(
      "/jobs?q=react&skills=a&skills=b&page=2",
    );
    expect(hrefWithParams("/dashboard/jobs", { tab: "recent", sort: "newest" }, { tab: null, sort: null })).toBe("/dashboard/jobs");
  });
});

describe("canViewJob", () => {
  const open: JobAccessSubject = { status: "OPEN", visibility: "PUBLIC", moderationStatus: "OK", deleted: false, isDemo: false };
  const member = { privileged: false, invitedOrApplied: false, demoMode: true };

  it("shows open, closed and filled public jobs to members", () => {
    expect(canViewJob(open, member)).toBe(true);
    expect(canViewJob({ ...open, status: "CLOSED" }, member)).toBe(true);
    expect(canViewJob({ ...open, status: "FILLED" }, member)).toBe(true);
    expect(canViewJob({ ...open, moderationStatus: "FLAGGED" }, member)).toBe(true);
  });

  it("hides drafts, paused, removed and deleted jobs from everyone but the client and admins", () => {
    for (const job of [
      { ...open, status: "DRAFT" as const },
      { ...open, status: "PAUSED" as const },
      { ...open, moderationStatus: "REMOVED" as const },
      { ...open, deleted: true },
    ]) {
      expect(canViewJob(job, member)).toBe(false);
      expect(canViewJob(job, { ...member, privileged: true })).toBe(true);
    }
  });

  it("shows invite-only jobs to invited freelancers and applicants only", () => {
    const inviteOnly = { ...open, visibility: "INVITE_ONLY" as const };
    expect(canViewJob(inviteOnly, member)).toBe(false);
    expect(canViewJob(inviteOnly, { ...member, invitedOrApplied: true })).toBe(true);
  });

  it("hides demo jobs while demo data is off", () => {
    expect(canViewJob({ ...open, isDemo: true }, member)).toBe(true);
    expect(canViewJob({ ...open, isDemo: true }, { ...member, demoMode: false })).toBe(false);
    expect(canViewJob({ ...open, isDemo: true }, { ...member, demoMode: false, privileged: true })).toBe(true);
  });
});

describe("jobCtaState", () => {
  const job = { status: "OPEN", isDemo: false } as JobDetailDTO;
  const state: JobViewerStateDTO = { isOwner: false, isAdmin: false, proposal: null, invited: false, saved: false };
  const freelancer: JobCtaViewer = { role: "FREELANCER", isDemo: false, readOnly: false };

  it("offers Apply now to a freelancer of the same data realm", () => {
    expect(jobCtaState(job, state, freelancer)).toEqual({ kind: "apply" });
  });

  it("sends applicants to their proposal", () => {
    expect(jobCtaState(job, { ...state, proposal: { id: "p1", status: "SUBMITTED" } }, freelancer)).toEqual({
      kind: "applied",
      proposalId: "p1",
    });
  });

  it("explains why others cannot apply", () => {
    expect(jobCtaState(job, { ...state, isOwner: true }, { ...freelancer, role: "CLIENT" }).kind).toBe("owner");
    expect(jobCtaState(job, { ...state, isAdmin: true }, { ...freelancer, role: "ADMIN" }).kind).toBe("admin");
    expect(jobCtaState(job, state, { ...freelancer, role: "CLIENT" }).kind).toBe("client");
    expect(jobCtaState({ ...job, status: "CLOSED" }, state, freelancer).kind).toBe("closed");
    expect(jobCtaState(job, state, { ...freelancer, readOnly: true }).kind).toBe("read-only");
  });

  it("replaces the action with a note across data realms", () => {
    expect(jobCtaState({ ...job, isDemo: true }, state, freelancer).kind).toBe("demo-job");
    expect(jobCtaState(job, state, { ...freelancer, isDemo: true }).kind).toBe("demo-account");
  });

  it("gives every real account on a sample job the sample note, and leaves admins and sample accounts as they are", () => {
    const sampleJob = { ...job, isDemo: true };
    expect(jobCtaState(sampleJob, state, { ...freelancer, role: "CLIENT" }).kind).toBe("demo-job");
    expect(jobCtaState(sampleJob, state, { ...freelancer, role: null }).kind).toBe("demo-job");
    expect(jobCtaState(sampleJob, { ...state, isAdmin: true }, { ...freelancer, role: "ADMIN" }).kind).toBe("admin");
    expect(jobCtaState(sampleJob, state, { ...freelancer, role: "CLIENT", isDemo: true }).kind).toBe("client");
    expect(jobCtaState(sampleJob, state, { ...freelancer, isDemo: true }).kind).toBe("apply");
    expect(jobCtaState(job, state, { ...freelancer, role: "CLIENT", isDemo: true }).kind).toBe("client");
  });
});
