import { expect, test } from "@playwright/test";
import { finishOnboarding, go, watchErrors } from "./helpers";

// Same header layout as a Capital One checking export: unsigned amounts, direction in "Transaction Type".
const CAPITAL_ONE_BANK = [
  "Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance",
  "1234,Payroll ACME,12/01/26,Credit,2500.00,3100.00",
  "1234,Grocery Store,12/02/26,Debit,82.45,3017.55",
  "1234,Coffee Shop,12/03/26,Debit,5.25,3012.30",
  "1234,Electric Bill,12/04/26,Debit,60.00,2952.30",
  "1234,Gas Station,12/05/26,Debit,40.00,2912.30",
  "1234,Restaurant,12/06/26,Debit,30.00,2882.30",
].join("\n");

test("Capital One bank CSV imports with correct directions, and an import can be swapped and undone", async ({
  page,
}) => {
  const errors = watchErrors(page, [/status of 404/]);
  await page.goto("/");
  await page.getByText("Open my command center").click();
  await finishOnboarding(page);

  await go(page, "/finance?tab=accounts");
  await page.getByRole("button", { name: "Add account" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("textbox", { name: "Account name" }).fill("360 Checking");
  await dlg.getByRole("button", { name: /Add account/ }).click();
  await expect(dlg).toHaveCount(0);

  await go(page, "/finance?tab=import");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "capital-one.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(CAPITAL_ONE_BANK),
    });
  await expect(
    page.getByText("Detected: Capital One bank account"),
  ).toBeVisible();
  await expect(page.getByText("Money in (1)")).toBeVisible();
  await expect(page.getByText("Money out (5)")).toBeVisible();
  // The Balance column sets the account balance to the statement's closing balance.
  await expect(
    page
      .getByRole("switch", { name: /statement’s \$2,882\.30/ })
      .or(page.getByRole("checkbox", { name: /statement’s \$2,882\.30/ })),
  ).toBeChecked();
  await page.getByRole("button", { name: "Import 6" }).click();
  await expect(page.getByText("Imported 6 transactions")).toBeVisible();
  await go(page, "/finance?tab=accounts");
  await expect(page.getByText("$2,882.30").first()).toBeVisible();

  // Income is only the paycheck.
  await go(page, "/finance?tab=import");
  await expect(page.getByText("360 Checking · 7 transactions")).toBeVisible();
  await expect(page.getByText(/1 in \$2,500\.00/)).toBeVisible();

  // Swap (as if the direction had been wrong), then swap back.
  await page.getByRole("button", { name: "Swap in/out" }).click();
  await page
    .getByRole("dialog", { name: /Swap money in and money out/ })
    .getByRole("button", { name: "Swap" })
    .click();
  await expect(page.getByText(/5 in \$217\.70/)).toBeVisible();
  await page.getByRole("button", { name: "Swap in/out" }).click();
  await page
    .getByRole("dialog", { name: /Swap money in and money out/ })
    .getByRole("button", { name: "Swap" })
    .click();
  await expect(page.getByText(/1 in \$2,500\.00/)).toBeVisible();

  // Undo removes exactly the imported rows.
  await page.getByRole("button", { name: "Undo import" }).click();
  await page
    .getByRole("dialog", { name: "Undo this import?" })
    .getByRole("button", { name: "Delete import" })
    .click();
  await expect(page.getByText("Import removed")).toBeVisible();
  await expect(page.getByText("360 Checking · 7 transactions")).toHaveCount(0);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("money moved between two of my accounts is suggested as a transfer and can be combined", async ({
  page,
}) => {
  const errors = watchErrors(page, [/status of 404/]);
  await page.goto("/");
  await page.getByText("Open my command center").click();
  await finishOnboarding(page);

  for (const name of ["360 Checking", "360 Savings"]) {
    await go(page, "/finance?tab=accounts");
    await page.getByRole("button", { name: "Add account" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.getByRole("textbox", { name: "Account name" }).fill(name);
    await dlg.getByRole("button", { name: /Add account/ }).click();
    await expect(dlg).toHaveCount(0);
  }

  const header =
    "Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount";
  const files: [string, string][] = [
    [
      "360 Checking",
      `${header}\n1234,Transfer to Savings,12/02/26,Debit,150.00\n1234,Grocery Store,12/03/26,Debit,20.00`,
    ],
    [
      "360 Savings",
      `${header}\n5678,Transfer from Checking,12/03/26,Credit,150.00`,
    ],
  ];
  for (const [account, csv] of files) {
    await go(page, "/finance?tab=import");
    await page
      .getByRole("combobox", { name: "Account" })
      .selectOption({ label: account });
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "x.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv),
      });
    await page.getByRole("button", { name: /^Import \d/ }).click();
    await expect(
      page.getByText(/Imported \d transaction/).last(),
    ).toBeVisible();
  }

  await go(page, "/finance?tab=import");
  await expect(
    page.getByText("Possible transfers between your accounts"),
  ).toBeVisible();
  await expect(page.getByText(/360 Checking → 360 Savings/)).toBeVisible();
  await page.getByRole("button", { name: "Make transfer" }).click();
  await page
    .getByRole("dialog", { name: /Combine into one transfer/ })
    .getByRole("button", { name: "Make transfer" })
    .click();
  await expect(page.getByText("Transfer recorded")).toBeVisible();
  await expect(
    page.getByText("Possible transfers between your accounts"),
  ).toHaveCount(0);
  expect(errors, errors.join("\n")).toEqual([]);
});
