// Asks for an edit in the real editor, runs it, and checks what the server saved.
// Usage: node ask.browser.cjs URL PROJECT_ID   (a project with speech and at least 3 cuts)
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const [url, project] = process.argv.slice(2);
  // The browser's fake microphone, so the voice button can be used without a person.
  const browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const step = (name) => console.log(`  ok  ${name}`);
  const get = async (path) => (await page.request.get(`${url}/api${path}`)).json();
  const head = async () => {
    const p = await get(`/projects/${project}`);
    return { p, edl: (await get(`/edls/${p.headEdlId}`)).edl };
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const card = page.locator("article").last();
  const planned = async (before) => {
    await page.waitForFunction((n) => document.querySelectorAll("article").length > n, before, {
      timeout: 60000,
    });
  };

  await page.goto(`${url}/p/${project}`);
  const box = page.getByLabel("What should change?");
  await box.waitFor();
  await page.waitForTimeout(500);
  const start = await head();

  let n = await page.locator("article").count();
  await box.fill("Make it faster");
  await box.press("Enter");
  await planned(n);
  assert.equal((await head()).p.headEdlId, start.p.headEdlId, "planning must not change the edit");
  await card.getByText("Make it faster").waitFor();
  step("a request gives a plan and changes nothing");

  n++;
  await card.getByRole("button", { name: "Give me 3 directions" }).click();
  await planned(n);
  const tabs = card.getByRole("tab");
  assert.equal(await tabs.count(), 3);
  await tabs.nth(1).click();
  const promised = (await card.getByText(/ becomes /).innerText()).split(" becomes ")[1];
  step("three directions");

  await card.getByRole("button", { name: "Run" }).click();
  await card.getByText(/^Done, version/).waitFor();
  const ran = await head();
  assert.equal(ran.edl.version, Math.max(...ran.p.edls.map((e) => e.version)));
  const tpf = (705600000 * ran.edl.sources[0].frameRate.den) / ran.edl.sources[0].frameRate.num;
  const fps = 705600000 / tpf;
  await page.getByText(new RegExp(`of ${promised.trim()}\\.`)).first().waitFor();
  step(`run: the timeline has the promised length, ${promised.trim()}`);

  // A selected clip limits the request to it.
  await page.getByRole("tab", { name: "Edits" }).click();
  await page.getByRole("button", { name: /^Cuts/ }).click();
  await page.locator("ol li button[title]").nth(3).click();
  await page.getByRole("tab", { name: "Ask" }).click();
  await page.getByText(/Only change the selected cut/).waitFor();
  n++;
  await box.fill("Relaxed here");
  await button("Plan").click();
  await planned(n);
  await card.getByText(/^Only /).waitFor();
  const target = (await get(`/projects/${project}/plans`)).at(-1).target;
  await card.getByRole("button", { name: "Run" }).click();
  await card.getByText(/^Done, version/).waitFor();
  const after = await head();
  const [r] = target.ranges;
  const outside = (edl) =>
    JSON.stringify(edl.ops.filter((o) => o.endTick <= r.startTick || o.startTick >= r.endTick));
  assert.equal(outside(after.edl), outside(ran.edl), "something outside the selection changed");
  step("a request about one cut changes nothing else");

  // Other ways to make a cut, and planning one cut again
  await page.getByRole("tab", { name: "Edits" }).click();
  await page.getByRole("button", { name: /^Cuts/ }).click();
  const option = page.locator("ol li ul li").filter({ hasNotText: "Regenerate" }).getByRole("button");
  for (let i = 0; i < (await button("Options").count()); i++) {
    await button("Options").nth(i).click();
    await button("Regenerate").waitFor();
    await page.getByText("Looking for other cuts").waitFor({ state: "detached" });
    if (await option.count()) break;
  }
  await option.first().click();
  await page.waitForTimeout(400);
  await page.getByText("All changes saved").waitFor();
  const changed = await head();
  assert.equal(changed.edl.version, after.edl.version + 1);
  assert.ok(changed.edl.ops.some((o) => o.locked), "a chosen option is the user's decision");
  step("another version of one cut");
  n = await page.locator("article").count();
  if (!(await button("Regenerate").isVisible())) await button("Options").first().click();
  await button("Regenerate").click();
  await planned(n);
  await card.getByText("Cut this part differently").waitFor();
  step("regenerate asks for a new plan of that cut");

  await button("Speak").click();
  await button("Stop recording").waitFor();
  await page.waitForTimeout(1500);
  await button("Stop recording").click();
  await button("Speak").waitFor({ timeout: 60000 });
  assert.ok(
    (await box.inputValue()) || (await page.getByText("No speech was heard.").count()),
    "a voice note must end in text or a reason",
  );
  step("a voice note goes through the speech model");

  assert.ok(fps > 0);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log("all steps passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
