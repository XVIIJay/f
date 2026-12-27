// Uses zooms, sounds, music, captions and effects in the real editor and checks what was saved.
// Usage: node polish.browser.cjs URL PROJECT_ID   (a scratch project with speech)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");

/** A short beep as a WAV file. */
function beep() {
  const samples = 24000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    wav.writeInt16LE(Math.round(9000 * Math.sin(i / 9) * (1 - i / samples)), 44 + i * 2);
  return wav;
}

(async () => {
  const [url, project] = process.argv.slice(2);
  const browser = await chromium.launch({
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const beepName = `Beep ${Date.now()}`;
  const step = (name) => console.log(`  ok  ${name}`);
  const get = async (path) => (await page.request.get(`${url}/api${path}`)).json();
  const head = async () => {
    await page.waitForTimeout(150);
    await page.getByText("All changes saved").waitFor();
    const p = await get(`/projects/${project}`);
    return { id: p.headEdlId, edl: (await get(`/edls/${p.headEdlId}`)).edl };
  };
  const on = (edl, type) => edl.ops.filter((o) => o.type === type && o.enabled !== false);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
  const kind = async (name) => {
    await tab("Edits");
    await page.getByRole("group", { name: "Kind of edit" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  };
  const slide = async (label, value) => {
    await page.getByLabel(label, { exact: false }).first().fill(String(value));
  };
  const pixels = () =>
    page.evaluate(() => {
      const c = document.querySelector("canvas[data-out]");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      return Array.from({ length: 4000 }, (_, i) => d[Math.floor((i * d.length) / 16000) * 4]);
    });
  const differs = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

  // Start with cuts only, whatever an earlier run left behind.
  const opened = await get(`/projects/${project}`);
  const left = (await get(`/edls/${opened.headEdlId}`)).edl;
  const cleared = await page.request.patch(`${url}/api/edls/${opened.headEdlId}/ops`, {
    data: {
      label: "Cuts only",
      ops: left.ops.filter((o) => o.type !== "cut").map((o) => ({ action: "delete", id: o.id })),
      levels: {},
      captionStyle: {},
    },
    headers: { origin: url },
  });
  assert.equal(cleared.status(), 201, await cleared.text());

  await page.goto(`${url}/p/${project}`);
  const box = page.getByLabel("What should change?");
  await box.waitFor();
  await page.waitForSelector("canvas[data-out]", { timeout: 20000 });

  // One request fills every kind; a kind can be left out before running
  await page.waitForLoadState("networkidle"); // earlier plans are on the page now
  const cards = await page.locator("article").count();
  await box.fill("An energetic YouTube video with pop captions and playful music");
  await box.press("Enter");
  await page.waitForFunction((n) => document.querySelectorAll("article").length > n, cards);
  const card = page.locator("article").last();
  await card.getByRole("button", { name: /^Sounds/ }).click();
  await card.getByRole("button", { name: "Run" }).click();
  await card.getByText(/^Done, version/).waitFor();
  let now = await head();
  for (const type of ["cut", "zoom", "caption", "music"])
    assert.ok(on(now.edl, type).length, `no ${type} in the edit`);
  assert.equal(on(now.edl, "sfx").length, 0, "a part left out was added all the same");
  assert.equal(now.edl.captionStyle.preset, "pop");
  step("one request adds zooms, captions and music, and leaves out the sounds");

  // Zooms: amount, settings, point, off switch
  await kind("Zooms");
  await slide("How much", 0.5);
  now = await head();
  assert.equal(now.edl.levels.zoom, 0.5);
  await page.locator("ol > li button[aria-expanded]").first().click();
  await slide("Size", 1.4);
  now = await head();
  const zoom = on(now.edl, "zoom").find((o) => o.params.scale === 1.4);
  assert.ok(zoom && zoom.locked && zoom.createdBy === "ai", "a changed zoom belongs to the user");
  await button("Choose the point").click();
  const canvas = await page.locator("canvas[data-out]").boundingBox();
  await page.mouse.click(canvas.x + canvas.width * 0.25, canvas.y + canvas.height * 0.25);
  now = await head();
  const aimed = now.edl.ops.find((o) => o.id === zoom.id).params;
  assert.ok(Math.abs(aimed.x - 0.25) < 0.02 && Math.abs(aimed.y - 0.25) < 0.02);
  step("zooms: how much, size and point");
  await button("Remove all").click();
  now = await head();
  assert.equal(on(now.edl, "zoom").length, 0);
  assert.ok(on(now.edl, "caption").length);
  await button("Undo").click();
  now = await head();
  assert.ok(on(now.edl, "zoom").length);
  step("remove all zooms, and undo it");

  // Effects show in the preview, and can follow something in the picture
  await page.getByRole("tab", { name: "Ask" }).click();
  await page.keyboard.press("Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.waitForTimeout(600);
  const plain = await pixels();
  await kind("Effects");
  await page.getByLabel("Effect to add").selectOption("circle");
  await button("Add an effect").click();
  now = await head();
  const circle = on(now.edl, "effect").find((o) => o.params.kind === "circle");
  assert.ok(circle);
  await button("Follow it").click();
  await button("Stop following").waitFor({ timeout: 30000 });
  now = await head();
  assert.ok(now.edl.ops.find((o) => o.id === circle.id).params.path.length > 1);
  await page.getByLabel("Effect to add").selectOption("vignette");
  await button("Add an effect").click();
  await slide("Strength", 1);
  await head();
  await page.waitForTimeout(300);
  assert.ok(differs(plain, await pixels()) > 1, "the preview did not change");
  step("effects: seen in the preview, and a circle that follows");

  // Big words and a light on one place
  const quiet = await pixels();
  await page.getByLabel("Effect to add").selectOption("bigText");
  await button("Add an effect").click();
  await page.getByLabel("Big words", { exact: true }).fill("So cool");
  await page.getByLabel("Big words", { exact: true }).press("Enter");
  await page.getByLabel("Design").selectOption("frost");
  await page.getByLabel("Arrives").selectOption("letters");
  now = await head();
  const big = on(now.edl, "effect").find((o) => o.params.kind === "bigText");
  assert.deepEqual(
    [big.params.text, big.params.design, big.params.enter], ["So cool", "frost", "letters"],
  ); // prettier-ignore
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.activeElement.blur());
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.waitForTimeout(500);
  assert.ok(differs(quiet, await pixels()) > 5, "the big words are not in the preview");
  await page.getByLabel("Effect to add").selectOption("spotlight");
  await button("Add an effect").click();
  await slide("Darkness", 1);
  now = await head();
  assert.equal(on(now.edl, "effect").find((o) => o.params.kind === "spotlight").params.strength, 1);
  step("effects: big words in a chosen design, and a spotlight");

  // Speed changes the length
  const length = async () => Number(await page.locator('canvas[role="img"]').getAttribute("data-length"));
  const before = await length();
  await page.keyboard.press("i"); // works although the slider was used last
  await page.evaluate(() => document.activeElement.blur());
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("o");
  await kind("Speed");
  await button("Add a speed change").click();
  now = await head();
  assert.equal(on(now.edl, "speed").length, 1);
  assert.ok((await length()) < before);
  await page.keyboard.press("Escape");
  step("a faster part makes the video shorter");

  // Captions: words, stress, style, names
  await kind("Captions");
  await page.locator("ol > li button[aria-expanded]").nth(1).click();
  const text = page.getByLabel("Caption text");
  await text.fill("Exactly what I typed");
  await text.press("Enter");
  now = await head();
  await page.locator("label", { hasText: /^Style/ }).locator("select").selectOption("impact");
  now = await head();
  assert.ok(on(now.edl, "caption").some((o) => o.params.look === "impact"));
  const typed = on(now.edl, "caption").find(
    (o) => o.params.words.map((w) => w.text).join(" ") === "Exactly what I typed",
  );
  assert.ok(typed);
  const stress = page.getByRole("group", { name: "Words to stress" });
  await stress.getByRole("button", { name: "typed" }).click();
  now = await head();
  assert.ok(now.edl.ops.find((o) => o.id === typed.id).params.words[3].strong);
  await tab("Captions");
  await button("Karaoke").click();
  await page.getByText("Hide swear words").click();
  now = await head();
  assert.equal(now.edl.captionStyle.preset, "karaoke");
  assert.equal(now.edl.captionStyle.hideRude, true);
  await button("Add a word").click();
  await page.getByLabel("Heard as").last().fill("offcutt");
  await page.getByLabel("Write as").last().fill("Offcut");
  await button("Save words").click();
  await page.getByText("Saved. New captions use it.").waitFor();
  assert.equal((await get("/dictionary")).entries.offcutt, "Offcut");
  step("captions: words, stress, style and names");

  // Library: search by meaning, add, ban, own file with its licence
  await tab("Library");
  await page.getByLabel("Search the library").fill("something breaks");
  await page.waitForTimeout(1200);
  const first = page.locator("ul > li").filter({ has: button("Ban") }).first();
  await first.getByRole("button", { name: "Add", exact: true }).click();
  now = await head();
  assert.equal(on(now.edl, "sfx").length, 1);
  await tab("Library"); // adding opened the sound's settings
  await first.getByRole("button", { name: "Ban" }).click();
  await first.locator('button[aria-pressed="true"]', { hasText: "Ban" }).waitFor();
  await first.getByRole("button", { name: "Ban" }).click();
  await first.locator('button[aria-pressed="false"]', { hasText: "Ban" }).waitFor();
  await page.getByLabel("Search the library").fill("");
  await button("Add your own").click();
  await page.locator('input[type="file"]').last().setInputFiles({ name: `${beepName}.wav`, mimeType: "audio/wav", buffer: beep() });
  assert.ok(await button("Add to the library").isDisabled(), "a file needs a licence");
  await page.getByText("I made this myself").click();
  await button("Add to the library").click();
  const own = page.locator("ul > li").filter({ hasText: beepName });
  await own.first().waitFor({ timeout: 15000 });
  await own.first().getByRole("button", { name: "Add", exact: true }).click();
  now = await head();
  const sounds = on(now.edl, "sfx");
  assert.ok(now.edl.assets.some((a) => a.name === beepName));
  assert.equal(sounds.length, 2);
  step("library: search, add, ban and an own sound");

  // A sound is dragged on the timeline
  const lane = page.locator('canvas[role="img"]');
  const beeps = sounds.find((o) => o.params.assetId === now.edl.assets.find((a) => a.name === beepName).id);
  await kind("Sounds");
  await page.locator("ol > li button[aria-expanded]").first().click();
  await button("Move to playhead").waitFor();
  await lane.focus().catch(() => {});
  await page.keyboard.press("End");
  await button("Move to playhead").click();
  now = await head();
  const moved = on(now.edl, "sfx").filter((o) => !sounds.some((s) => s.id === o.id && s.startTick === o.startTick));
  assert.equal(moved.length, 1);
  assert.ok(beeps);
  step("a sound moves to the playhead");

  // Playing: sound and pictures with everything on
  await page.keyboard.press("Home");
  await page.keyboard.press("Space");
  await page.waitForTimeout(2500);
  await page.keyboard.press("k");
  assert.ok(Number(await page.locator("canvas[data-out]").getAttribute("data-out")) > 20);
  step("plays with everything on");

  // Files to publish
  await button("Subtitles and credits").click();
  await page.getByLabel("Credits").waitFor();
  const [srt] = await Promise.all([page.waitForEvent("download"), page.getByText("Captions .srt").click()]);
  const lines = fs.readFileSync(await srt.path(), "utf8");
  assert.match(lines, /^1\r?\n00:00:\d\d,\d{3} --> /);
  assert.match(lines, /Exactly what I typed/);
  await button("Subtitles and credits").click();
  step("subtitle file and credits");

  // Deleting, and leaving the shared names as they were
  await tab("Library");
  await own.first().getByRole("button", { name: "Delete" }).click();
  await page.getByText(/uses this file/).waitFor(); // a file in an edit stays
  await button("Add your own").click();
  await page.locator('input[type="file"]').last().setInputFiles({ name: "Spare.wav", mimeType: "audio/wav", buffer: beep() });
  await page.getByText("I made this myself").click();
  await button("Add to the library").click();
  const spare = page.locator("ul > li").filter({ hasText: "Spare" });
  await spare.first().getByRole("button", { name: "Delete" }).click();
  await spare.first().waitFor({ state: "detached" });
  step("an own file can be deleted unless an edit uses it");
  const { offcutt: _, ...entries } = (await get("/dictionary")).entries;
  await page.request.put(`${url}/api/dictionary`, { data: { entries }, headers: { origin: url } });

  const real = errors.filter((e) => !e.includes("status of 409")); // the refusal above
  assert.deepEqual(real, [], errors.join("\n"));
  await browser.close();
  console.log("all steps passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
