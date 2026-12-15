import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarketplaceAccessNote, type AccessNoteViewer } from "@/components/marketing/marketplace-access-note";
import { milestoneRecordText } from "@/components/marketing/trust-points";

/**
 * Marketing copy while checkout is closed (§18): nothing asks anyone to choose
 * a membership or describes Razorpay payments as working before they open.
 */

function textOf(markup: string): string {
  return markup.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function note(viewer: AccessNoteViewer | null, checkoutOpen: boolean): string {
  return renderToStaticMarkup(createElement(MarketplaceAccessNote, { viewer, checkoutOpen }));
}

const NON_MEMBER: AccessNoteViewer = { role: "FREELANCER", isDemo: false, membership: { hasAccess: false } };

describe("MarketplaceAccessNote", () => {
  it("points signed-in accounts without a membership to /membership, as “About membership” while checkout is closed", () => {
    const open = note(NON_MEMBER, true);
    expect(textOf(open)).toContain("Your account needs a membership to open jobs and freelancer profiles, apply and hire.");
    expect(textOf(open)).toContain("See membership options");
    expect(textOf(open)).not.toContain("not open yet");

    const closed = note(NON_MEMBER, false);
    expect(closed).toContain('href="/membership"');
    expect(textOf(closed)).toContain("Membership checkout is not open yet.");
    expect(textOf(closed)).toContain("About membership");
    expect(textOf(closed)).not.toMatch(/membership options|choose a (?:plan|membership)/i);
  });

  it("tells visitors that checkout is not open yet instead of asking them to choose a membership", () => {
    expect(textOf(note(null, true))).toContain("Create an account to get started, then choose a membership.");
    const closed = textOf(note(null, false));
    expect(closed).toContain("membership checkout is not open yet");
    expect(closed).not.toContain("choose a membership");
  });

  it("shows nothing to members, staff and sample accounts", () => {
    expect(note({ ...NON_MEMBER, membership: { hasAccess: true } }, false)).toBe("");
    expect(note({ ...NON_MEMBER, role: "ADMIN" }, false)).toBe("");
    expect(note({ ...NON_MEMBER, isDemo: true }, false)).toBe("");
  });
});

describe("milestoneRecordText", () => {
  it("describes Razorpay milestone payments in the future tense while checkout is closed", () => {
    expect(milestoneRecordText("RAZORPAY")).toContain("Clients pay approved milestones through Razorpay");
    const closed = milestoneRecordText("RAZORPAY", false);
    expect(closed).toContain("Once payments open, clients will pay approved milestones through Razorpay");
    expect(closed).not.toContain("Clients pay approved milestones through Razorpay");
    expect(closed).toContain("FORGE does not offer escrow or payment protection.");
  });

  it("keeps the off-platform and unknown wording whatever the checkout state", () => {
    expect(milestoneRecordText("OFF_PLATFORM", false)).toBe(milestoneRecordText("OFF_PLATFORM", true));
    expect(milestoneRecordText(null, false)).toBe(milestoneRecordText(null, true));
    expect(milestoneRecordText("OFF_PLATFORM", false)).toContain("Clients pay freelancers directly");
  });
});
