// What: public certificate verification (docs/CERTIFICATES.md) on the production build: the QR URL of TF-DA-0314 answers 200 with the registry record, the original PNG loads at full size and downloads byte for byte, a refresh works, unknown, superseded and differently cased IDs are real 404s, and the page fits every width. The revoked and missing-image states are covered by tests/unit/certificates/page.test.ts (the shipped registry has neither).
// Inputs: the app under test (the standalone server) and public/certificates/TF-DA-0314.png.
// Outputs: Playwright results tagged @smoke and @certificates; page health (console errors, page errors, 5xx) fails a test as everywhere.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expectNoHorizontalOverflow, VIEWPORTS } from "../support/layout";
import { expect, test } from "../support/fixtures";

const CERTIFICATE_ID = "TF-DA-0314";
const PAGE_PATH = `/certificates/verified/${CERTIFICATE_ID}`;
const IMAGE_PATH = `/certificates/${CERTIFICATE_ID}.png`;
const ORIGINAL = readFileSync(path.join(process.cwd(), "public", IMAGE_PATH));

const certificateImage = (page: Page) => page.getByRole("img", { name: /^Certificate TF-DA-0314:/ });

test.describe("certificate verification", { tag: ["@smoke", "@certificates"] }, () => {
  test("the QR URL of TF-DA-0314 shows the verified record and the original certificate", async ({ page, request }) => {
    const response = await page.goto(PAGE_PATH);
    expect(response?.status(), "the verification URL answers 200").toBe(200);
    await expect(page).toHaveTitle("Certificate TF-DA-0314: Vinay Maheshwari · FORGE");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${PAGE_PATH}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Certificate verification");
    await expect(page.getByRole("heading", { level: 2, name: "Verified" })).toBeVisible();
    await expect(page.getByText("This certificate is valid in the TelosForge certificate registry.")).toBeVisible();
    await expect(page.getByText(/no external accreditation is claimed/)).toBeVisible();

    const details = page.getByRole("region", { name: "Certificate details" });
    for (const [label, value] of [
      ["Student", "Vinay Maheshwari"],
      ["Course", "Professional Certification in Data Analytics"],
      ["Certificate ID", CERTIFICATE_ID],
      ["Issued by", "TelosForge Academy"],
      ["Issue date", "23 December 2026"],
      ["Delivery mode", "On-site"],
      ["Credential type", "Internal Course Completion Certificate"],
      ["Verification authority", "TelosForge Academy"],
      //["External accreditation", "None claimed"],
      ["Status", "Valid"],
    ] as const) {
      const row = details.locator("div", { has: page.getByText(label, { exact: true }) });
      await expect(row.locator("dd"), label).toHaveText(value);
    }

    // The original PNG, at its own resolution.
    const image = certificateImage(page);
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", IMAGE_PATH);
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0))).toBe(2048);
    expect(await image.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(1447);
    const served = await request.get(IMAGE_PATH);
    expect(served.status()).toBe(200);
    expect(served.headers()["content-type"]).toContain("image/png");
    expect(Buffer.compare(await served.body(), ORIGINAL), "the served image is the original file").toBe(0);

    // Download and full-resolution view.
    await expect(page.getByRole("link", { name: "View full resolution" })).toHaveAttribute("href", IMAGE_PATH);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download certificate" }).click()]);
    expect(download.suggestedFilename()).toBe(`${CERTIFICATE_ID}.png`);
    expect(Buffer.compare(readFileSync(await download.path()), ORIGINAL), "the download is the original file").toBe(0);

    // A refresh (and a direct visit) renders the same record.
    const reloaded = await page.reload();
    expect(reloaded?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 2, name: "Verified" })).toBeVisible();
  });

  test("fits every width without cropping the certificate", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(PAGE_PATH);
      await expect(page.getByRole("heading", { level: 2, name: "Verified" })).toBeVisible();
      await expectNoHorizontalOverflow(page, `${PAGE_PATH} at ${viewport.name}`);
      const box = await certificateImage(page).boundingBox();
      expect(box, viewport.name).not.toBeNull();
      expect(box?.width ?? Infinity, `${viewport.name}: the image fits the screen`).toBeLessThanOrEqual(viewport.width);
      expect((box?.height ?? 0) / (box?.width ?? 1), `${viewport.name}: aspect ratio kept`).toBeCloseTo(1447 / 2048, 2);
    }
  });

  test("unknown, superseded and differently cased IDs are real 404s that show no certificate", async ({ page, request }) => {
    for (const certificateId of ["TF-DA-0001", "TF-DA-0315", "tf-da-0314", "TF-DA-0314.png"]) {
      const response = await request.get(`/certificates/verified/${certificateId}`);
      expect(response.status(), certificateId).toBe(404);
      expect(await response.text(), certificateId).not.toContain("Vinay Maheshwari");
    }
    const response = await page.goto("/certificates/verified/TF-DA-0001");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("We could not find that page");
  });
});
