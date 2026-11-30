import { test, expect } from "@playwright/test";

// The product page's get/buy action: "Free Download" for free products, "Download it — <price>" for paid ones, green, shown at the
// top next to the price and again right after the description and screenshots. Same action as before (add to cart → checkout).

// Tailwind v4 reports computed colours as oklch(), so the test checks the green class rather than an rgb() value.
const GREEN_CLASS = /bg-emerald-600/;

test("a free product shows a green Free Download button at the top and again after the description", async ({ page }) => {
  await page.goto("/marketplace/e2e-free-product");
  const buttons = page.getByRole("button", { name: "Free Download" });
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    await expect(button).toBeVisible();
    await expect(button).toHaveClass(GREEN_CLASS);
  }

  // The second one sits after the description (inside the Overview tab, below its text and any screenshots).
  const after = page.getByTestId("download-after-description");
  await expect(after.getByRole("button", { name: "Free Download" })).toBeVisible();
  const description = (await page.getByText("Seeded for Playwright", { exact: false }).last().boundingBox())!;
  expect((await after.boundingBox())!.y).toBeGreaterThan(description.y);

  // Same behaviour as the top button: signed out, it sends you to sign in (nothing else changed).
  await after.getByRole("button", { name: "Free Download" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in/);
});

test("a paid subscription product says Download it with its monthly price", async ({ page }) => {
  await page.goto("/marketplace/e2e-subscription-product");
  const buttons = page.getByRole("button", { name: /^Download it — \$\d+\.\d{2}\/mo$/ });
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toHaveClass(GREEN_CLASS);
  await expect(page.getByRole("button", { name: /^(Buy|Subscribe|Get for free)/ })).toHaveCount(0);
});
