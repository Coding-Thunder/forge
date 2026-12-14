import { isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import ClientDashboardPage from "@/app/client/dashboard/page";
import FreelancerDashboardPage from "@/app/dashboard/page";
import { createPlatformSettings, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectRedirect, setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

/**
 * The dashboards are member-only pages (Payment Shield, §18): accounts
 * without membership access go to /membership?next=<page>, the other role to
 * /unauthorized, signed-out visitors to the login page. Members, including
 * complimentary ones and showcase accounts, get the page.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];

const PAGES = [
  { role: "FREELANCER", path: "/dashboard", render: () => FreelancerDashboardPage() },
  { role: "CLIENT", path: "/client/dashboard", render: () => ClientDashboardPage() },
] as const;

function onPage(pathname: string): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": "" });
}

async function signedIn(options: Parameters<typeof createPasswordUser>[0]) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

/** The page's title (the PageHeader is the first element of the returned fragment). */
function headingOf(element: unknown): unknown {
  if (!isValidElement(element)) return undefined;
  const children = (element as ReactElement<{ children: unknown }>).props.children;
  const first = Array.isArray(children) ? children[0] : children;
  return isValidElement(first) ? (first as ReactElement<{ title?: unknown }>).props.title : undefined;
}

describe.each(PAGES)("$path", ({ role, path, render }) => {
  it.each(WITHOUT_ACCESS)("sends an account with membership %s to /membership?next=", async (fixture) => {
    await signedIn({ role, membership: fixture });
    onPage(path);
    const target = await expectRedirect(render(), "/membership");
    expect(target).toBe(`/membership?next=${encodeURIComponent(path)}`);
  });

  it("sends signed-out visitors to the login page", async () => {
    onPage(path);
    await expectRedirect(render(), `/login?next=${encodeURIComponent(path)}`);
  });

  it("sends the other role to /unauthorized", async () => {
    await signedIn({ role: role === "CLIENT" ? "FREELANCER" : "CLIENT", membership: "active" });
    onPage(path);
    await expectRedirect(render(), "/unauthorized");
  });

  it.each(["active", "complimentary"] as const)("renders for a member (%s), greeting them by first name", async (fixture) => {
    await signedIn({ role, membership: fixture, fullName: "Meera Iyer" });
    onPage(path);
    const element = await render();
    expect(isValidElement(element)).toBe(true);
    expect(headingOf(element)).toMatch(/^Good (morning|afternoon|evening), Meera$/);
  });

  it("renders for a showcase account", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true } });
    await signedIn({ role, isDemo: true, isShowcase: true, fullName: "Asha Rao" });
    onPage(path);
    const element = await render();
    expect(headingOf(element)).toMatch(/, Asha$/);
  });
});
