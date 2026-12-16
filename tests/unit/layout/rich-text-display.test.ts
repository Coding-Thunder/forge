import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichTextDisplay } from "@/components/shared/rich-text-display";

/** User-written text on job pages, profiles and proposals: "- " lines become a list, nothing else changes. */

function render(text: string): string {
  return renderToStaticMarkup(createElement(RichTextDisplay, { text }));
}

describe("RichTextDisplay", () => {
  it("renders “- ” lines as one list after their lead line", () => {
    const html = render("Scope:\n- One\n- Two\n\nThanks.");
    expect(html).toContain('<p class="whitespace-pre-wrap">Scope:</p>');
    expect(html.match(/<ul/g)).toHaveLength(1);
    expect(html).toContain(">One</li>");
    expect(html).toContain(">Two</li>");
    expect(html).toContain('<p class="whitespace-pre-wrap">Thanks.</p>');
  });

  it("keeps an indented list together and folds a wrapped line into its item", () => {
    const indented = render("Intro\n\n  - A\n  - B");
    expect(indented.match(/<ul/g)).toHaveLength(1);
    expect(indented).toContain(">A</li>");
    expect(indented).toContain(">B</li>");
    expect(indented).not.toContain("- B");

    const nested = render("- Design\n  - Logo\n  - Colours\n- Copy");
    expect(nested.match(/<ul/g)).toHaveLength(1);
    expect(nested.match(/<li/g)).toHaveLength(4);

    const wrapped = render("- Review contracts that\n  arrive weekly\n- Flag risky clauses");
    expect(wrapped.match(/<li/g)).toHaveLength(2);
    expect(wrapped).toContain(">Review contracts that\narrive weekly</li>");
  });

  it("leaves text without list lines as written, a dash with no space included", () => {
    const html = render("Discount:\n-5% for early payment");
    expect(html).not.toContain("<ul");
    expect(html).toContain("Discount:\n-5% for early payment");
  });
});
