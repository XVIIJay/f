// Shapes, dragging a subject, Shorts and both exports, in the real editor.
// Usage: node tests/outputs.browser.cjs http://localhost:3000 PROJECT_ID
// The project needs speech and an edit. It is changed, so use a spare one.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const [, , site, id] = process.argv;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const canvas = page.locator("canvas").first();
  const shape = (ratio) =>
    page.waitForFunction(
      (want) => {
        const c = document.querySelector("canvas");
        return Math.abs(c.width / c.height - want) < 0.01;
      },
      ratio,
      { timeout: 120_000 },
    );
  const saved = () => page.getByText("All changes saved").waitFor();
  const step = (text) => console.log("ok", text);

  await page.goto(`${site}/p/${id}`);
  await page.waitForSelector("canvas[data-out]");
  await tab("Shorts");
  if (await button("Back to the long video").count()) await button("Back to the long video").click();

  await tab("Frame");
  await button("9:16").click();
  await shape(9 / 16);
  await button("1:1").click();
  await shape(1);
  await saved();
  await button("Undo").click();
  await shape(9 / 16);
  step("shapes and undo");

  const look = () => canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(1000);
  await button("Frame every shot again").waitFor();
  const layout = page.getByLabel("Layout").first();
  const [before, was] = [await look(), await layout.inputValue()];
  await layout.selectOption(was === "fill" ? "crop" : "fill");
  await saved();
  await page.waitForTimeout(500);
  assert.notEqual(await look(), before);
  if (was !== "fill") await layout.selectOption(was);
  await saved();
  await page.waitForTimeout(500);
  const plain = await look();
  const box = await canvas.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 50, y, { steps: 5 });
  await page.mouse.up();
  await saved();
  await page.waitForTimeout(500);
  assert.notEqual(await look(), plain);
  step("a layout, and dragging what a shot shows");

  await tab("Shorts");
  await page.getByRole("button", { name: /^Find (Shorts|again)$/ }).click();
  await page.getByText("est.").first().waitFor({ timeout: 120_000 });
  await page.getByText("They do not predict views").waitFor();
  await page.getByRole("button", { name: /^(In order|Strongest|Shorter|With)/ }).first().click();
  await button("Back to the long video").waitFor({ timeout: 120_000 });
  await shape(9 / 16);
  assert.equal(await button("Undo").isEnabled(), false);
  assert.equal(await button("Redo").isEnabled(), false);
  step("a Short opens as its own edit");

  await button("Export").click();
  await page.getByText("What becomes of this edit").waitFor();
  await button("Export project").click();
  await page.getByText("projects match").waitFor({ timeout: 200_000 });
  step("a project for other editors");
  await button("Export video").click();
  await page.getByText("checks passed").first().waitFor({ timeout: 300_000 });
  step("a video");

  await page.keyboard.press("Escape");
  await tab("Shorts");
  await button("Back to the long video").click();
  await button("Back to the long video").waitFor({ state: "detached" });
  await shape(9 / 16);
  step("back to the long video");
  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
