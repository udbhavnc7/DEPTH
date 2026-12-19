import { chromium } from "playwright";

const APP_URL = process.env.DEPTH_APP_URL ?? "http://localhost:1420";

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "no-preference",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(APP_URL, { waitUntil: "networkidle" });

    // 1. Live API mode must NOT show FIXTURE badge
    const fixtureCount = await page.locator('[data-testid="fixture-badge"]').count();
    assert(fixtureCount === 0, "Live API mode must not display FIXTURE badge");

    // Verify no horizontal scroll at 390x844
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert(!overflow390, "No horizontal overflow at 390x844");

    // Verify touch targets >= 48px
    const pg16Btn = page.getByRole("button", { name: "PostgreSQL 16" });
    const btnBox = await pg16Btn.boundingBox();
    assert(btnBox && btnBox.height >= 48, `PostgreSQL 16 target height >= 48 (got ${btnBox?.height})`);

    // 2. Search PostgreSQL 16 live corpus
    await pg16Btn.click();
    await page.getByLabel("Question or identifier").fill("Can MERGE use RETURNING?");
    await page.getByRole("button", { name: "Search" }).click();

    await page.getByText("Unsupported").first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Why this result" }).first().click();
    await page.locator('[data-testid="trace-details"]').waitFor();

    // Open source passage sheet and close
    await page.getByRole("button", { name: "Read source" }).first().click();
    await page.getByRole("dialog").waitFor();
    const sheetText = await page.getByRole("dialog").innerText();
    assert(
      sheetText.includes("https://www.postgresql.org/docs/16/sql-merge.html"),
      "Expected real PG 16 sql-merge URL in PassageSheet"
    );
    await page.getByRole("button", { name: "Close source passage" }).click();

    // 3. Compare in portrait (stacked) then landscape 844x390 (2 columns)
    await page.getByRole("button", { name: "Compare with 17" }).click();
    await page.locator('[data-testid="compare-verdict"]').waitFor({ timeout: 10000 });
    const verdict = await page.locator('[data-testid="compare-verdict"]').innerText();
    assert(verdict.includes("Capability changed"), `Expected Capability changed, got: ${verdict}`);

    const portraitCols = await page.locator('[data-testid="compare-columns"] > article').all();
    const pLeft = await portraitCols[0].boundingBox();
    const pRight = await portraitCols[1].boundingBox();
    assert(pLeft && pRight && pRight.y > pLeft.y, "Portrait compare panels must stack vertically");

    await page.setViewportSize({ width: 844, height: 390 });
    const lLeft = await portraitCols[0].boundingBox();
    const lRight = await portraitCols[1].boundingBox();
    assert(
      lLeft && lRight && Math.abs(lLeft.y - lRight.y) < 4 && lRight.x > lLeft.x,
      "Landscape >=720px compare panels must align side-by-side in 2 columns"
    );

    // 4. Save pair + private note + verify public Markdown handoff excludes private canary
    await page.getByRole("button", { name: "Save both" }).click();
    await page.getByRole("button", { name: "Save to device" }).click();
    await page.getByRole("tab", { name: /Library \(1\)/ }).click();
    await page.getByRole("button", { name: "Open saved decision" }).click();
    await page.getByLabel(/Private note/i).fill("E2E_PRIVATE_NOTE_CANARY");
    await page.getByRole("button", { name: "Save note" }).click();
    await page.getByRole("button", { name: "Export handoff" }).click();
    const handoffText = await page.getByRole("dialog").innerText();
    assert(!handoffText.includes("E2E_PRIVATE_NOTE_CANARY"), "Handoff leaked private note");
    await page.getByRole("button", { name: "Close handoff preview" }).click();

    // 5. Error Inspector against live API (23505 -> unique_violation)
    await page.getByRole("tab", { name: "Search" }).click();
    await page.getByRole("button", { name: "Inspect error" }).click();
    await page
      .getByLabel(/Raw error paste/i)
      .fill("CANARY_RAW_LOG SQLSTATE: 23505 customer_id=42");
    await page.getByRole("button", { name: "23505" }).click();
    await page.getByRole("button", { name: "Look up 23505" }).click();
    await page.locator('[data-testid="condition-card"]').waitFor({ timeout: 10000 });
    const cardText = await page.locator('[data-testid="condition-card"]').innerText();
    assert(cardText.includes("unique_violation"), "Expected unique_violation from live API");
    await page.getByRole("button", { name: "Close error inspector" }).click();

    // 6. Test 320px narrow screen, 200% zoom, and light theme
    await page.setViewportSize({ width: 320, height: 568 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert(!overflow320, "No horizontal overflow at 320x568");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
      document.documentElement.setAttribute("data-theme", "light");
    });
    const overflow200 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert(!overflow200, "No horizontal overflow at 200% type scale");

    assert(errors.length === 0, `Unexpected browser errors: ${errors.join(" | ")}`);
    console.log("Playwright live mobile E2E passed across 390x844, 844x390, 320x568, and 200% zoom.");
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
