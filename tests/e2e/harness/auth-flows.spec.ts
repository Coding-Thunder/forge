// What: self-test of support/flows/auth.ts against a tiny local mock of the specified auth pages (/register, /onboarding role step, /login, account menu, mobile menu sheet), so the helpers' locators and waits are exercised before F3's real pages exist.
// Inputs: a throwaway HTTP server on 127.0.0.1 per worker (no app needed; runs with E2E_SIM_ONLY=1); its URL replaces baseURL in this file only.
// Outputs: assertions that register, chooseRole, signIn and every signOut path work and end with the expected URL and cookie state.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "../support/fixtures";
import { chooseRole, hasSessionCookie, register, signIn, signOut } from "../support/flows/auth";

interface MockSite {
  url: string;
  close(): Promise<void>;
}

const SIGN_IN = 'document.cookie = "forge.session_token=mock; path=/";';
const SIGN_OUT = 'document.cookie = "forge.session_token=; Max-Age=0; path=/"; location.href = "/";';

// Scripts use getElementById: ids such as "open" or "confirm" would otherwise resolve to window.open / window.confirm.
const PAGES: Record<string, string> = {
  "/": "<main><h1>Home</h1></main>",
  "/register": `<main><h1>Create your account</h1>
<form id="form" novalidate>
  <label for="fullName">Full name</label><input id="fullName" autocomplete="name">
  <label for="email">Email</label><input id="email" type="email">
  <label for="password">Password</label><input id="password" type="password">
  <button type="button" aria-label="Show password">Show</button>
  <label for="confirmPassword">Confirm password</label><input id="confirmPassword" type="password">
  <input id="terms" type="checkbox"><label for="terms">I accept the Terms of Service and the Privacy Policy</label>
  <button type="submit">Create account</button>
</form></main>
<script>
var $ = function (id) { return document.getElementById(id); };
$("form").addEventListener("submit", function (event) {
  event.preventDefault();
  var password = $("password").value;
  var ok = $("fullName").value.length > 1 && $("email").value.indexOf("@") > 0 && password.length >= 10 && password === $("confirmPassword").value && $("terms").checked;
  if (!ok) { document.body.insertAdjacentHTML("beforeend", "<p role='alert'>Check the form</p>"); return; }
  ${SIGN_IN} location.href = "/onboarding";
});
</script>`,
  "/onboarding": `<header>Signed in <button type="button" id="signOut">Sign out</button></header>
<main>
  <section id="welcome"><h1>Welcome</h1><button type="button" id="next1">Continue</button></section>
  <section id="roleStep" hidden><h1>How will you use FORGE?</h1>
    <div role="radiogroup" aria-label="Role">
      <label><input type="radio" name="role" value="CLIENT"> Client: hire freelancers</label>
      <label><input type="radio" name="role" value="FREELANCER"> Freelancer: find work</label>
    </div>
    <button type="button" id="next2">Continue</button>
  </section>
  <section id="done" hidden><h1>Role saved</h1><p id="saved"></p></section>
</main>
<script>
var $ = function (id) { return document.getElementById(id); };
$("next1").onclick = function () { $("welcome").hidden = true; $("roleStep").hidden = false; };
$("next2").onclick = function () {
  var chosen = document.querySelector("input[name=role]:checked");
  if (!chosen) return;
  $("saved").textContent = "Role: " + chosen.value; $("roleStep").hidden = true; $("done").hidden = false;
};
$("signOut").onclick = function () { ${SIGN_OUT} };
</script>`,
  "/login": `<main><h1>Sign in</h1>
<form id="form" novalidate>
  <label for="email">Email</label><input id="email" type="email">
  <label for="password">Password</label><input id="password" type="password">
  <button type="submit">Sign in</button> <a href="/forgot-password">Forgot password?</a>
</form></main>
<script>
var $ = function (id) { return document.getElementById(id); };
$("form").addEventListener("submit", function (event) {
  event.preventDefault();
  if (!$("email").value || !$("password").value) return;
  ${SIGN_IN}
  location.href = new URLSearchParams(location.search).get("next") || "/dashboard";
});
</script>`,
  "/dashboard": `<header>
  <button type="button" id="account" aria-label="Account menu for E2E Freelancer" aria-haspopup="menu" aria-expanded="false">EF</button>
  <div role="menu" id="menu" hidden><div role="menuitem" tabindex="-1" id="signOut">Sign out</div></div>
</header><main><h1>Dashboard</h1></main>
<script>
var $ = function (id) { return document.getElementById(id); };
$("account").onclick = function () { $("menu").hidden = !$("menu").hidden; $("account").setAttribute("aria-expanded", String(!$("menu").hidden)); };
$("signOut").onclick = function () { ${SIGN_OUT} };
</script>`,
  "/pricing": `<header><button type="button" id="openMenu" aria-label="Open menu">Menu</button>
  <div role="dialog" aria-label="Menu" id="sheet" hidden><a href="/dashboard">Dashboard</a> <button type="button" id="signOut">Sign out</button></div>
</header><main><h1>Pricing</h1></main>
<script>
var $ = function (id) { return document.getElementById(id); };
$("openMenu").onclick = function () { $("sheet").hidden = false; };
$("signOut").onclick = function () { ${SIGN_OUT} };
</script>`,
};

async function startMockAuthSite(): Promise<MockSite> {
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const body = PAGES[pathname];
    res.writeHead(body ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Mock ${pathname}</title></head><body>${body ?? "<h1>Not found</h1>"}</body></html>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

const it = test.extend<object, { mockSite: MockSite }>({
  mockSite: [
    async ({}, provide) => {
      const site = await startMockAuthSite();
      try {
        await provide(site);
      } finally {
        await site.close();
      }
    },
    { scope: "worker" },
  ],
  // Relative URLs in the flows (/register, /login, ...) go to the mock in this file.
  baseURL: async ({ mockSite }, provide) => {
    await provide(mockSite.url);
  },
});

test.describe("auth flow helpers (mock pages)", { tag: "@harness" }, () => {
  it("register, choose the FREELANCER role past an earlier step, sign out from the onboarding header", async ({ page, newAccount }) => {
    const account = newAccount("FREELANCER");
    await register(page, account);
    await expect(page).toHaveURL(/\/onboarding$/);
    expect(await hasSessionCookie(page)).toBe(true);
    await chooseRole(page, "FREELANCER");
    await expect(page.getByText("Role: FREELANCER")).toBeVisible();
    await signOut(page);
    await expect(page).toHaveURL(/\/$/);
  });

  it("chooses CLIENT, not the option that mentions freelancers", async ({ page, newAccount }) => {
    await register(page, newAccount("CLIENT"));
    await chooseRole(page, "CLIENT");
    await expect(page.getByText("Role: CLIENT")).toBeVisible();
  });

  it("signs in with next and signs out through the account menu", async ({ page, newAccount }) => {
    await signIn(page, newAccount("FREELANCER"), { next: "/dashboard" });
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await hasSessionCookie(page)).toBe(true);
    await signOut(page);
    expect(await hasSessionCookie(page)).toBe(false);
  });

  it("signs out through the mobile menu sheet", async ({ page, newAccount }) => {
    await signIn(page, newAccount("CLIENT"), { next: "/pricing" });
    await expect(page).toHaveURL(/\/pricing$/);
    await signOut(page);
    expect(await hasSessionCookie(page)).toBe(false);
  });
});
