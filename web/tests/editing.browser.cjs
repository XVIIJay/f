// Makes every kind of edit in the real editor and checks what the server saved.
// Usage: node editing.browser.cjs URL PROJECT_ID   (a project with speech and at least 3 cuts)
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const [url, project] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  const get = async (path) => (await page.request.get(`${url}/api${path}`)).json();
  const settle = async () => {
    await page.waitForTimeout(150);
    await page.getByText("All changes saved").waitFor();
  };
  const head = async () => {
    await settle();
    const p = await get(`/projects/${project}`);
    const version = p.edls.find((e) => e.id === p.headEdlId);
    const { edl } = await get(`/edls/${p.headEdlId}`);
    const tpf = (705600000 * edl.sources[0].frameRate.den) / edl.sources[0].frameRate.num;
    const cuts = edl.ops
      .filter((o) => o.enabled && o.type === "cut")
      .map((o) => [o.startTick / tpf, o.endTick / tpf])
      .sort((a, b) => a[0] - b[0]);
    const removed = cuts.reduce((n, [a, b]) => n + b - a, 0);
    return { id: p.headEdlId, version, edl, tpf, cuts, removed, count: p.edls.length };
  };
  const step = (name) => console.log(`  ok  ${name}`);
  const lane = page.locator('canvas[role="img"]');
  const playhead = async () => Number(await lane.getAttribute("data-playhead"));

  await page.goto(`${url}/p/${project}`);
  await page.waitForSelector("canvas[data-frame]", { timeout: 20000 });
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page.waitForSelector("[data-word]");
  const start = await head();
  const struck = page.locator("[data-word].line-through"); // a plan may have removed words already
  const struckBefore = await struck.count();
  const total = start.edl.sources[0].durationFrames;
  const box = await lane.boundingBox();
  const scale = box.width / (total - start.removed);
  // Position on screen of a kept source frame at "fit" zoom.
  const at = (h, frame) =>
    box.x +
    (box.width / (total - h.removed)) *
      (frame - h.cuts.filter((c) => c[1] <= frame).reduce((n, [a, b]) => n + b - a, 0));
  const mid = box.y + 55;

  // Transcript: cut three words, then undo and redo
  await page.locator('[data-word="4"]').hover();
  const a = await page.locator('[data-word="4"]').boundingBox();
  const b = await page.locator('[data-word="6"]').boundingBox();
  await page.mouse.move(a.x + 1, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Cut 3 words" }).waitFor();
  await page.keyboard.press("Delete");
  let now = await head();
  assert.ok(now.removed > start.removed, "words were not cut");
  assert.equal(await struck.count(), struckBefore + 3);
  assert.match(now.version.label, /^Cut “/);
  const afterWords = now;
  step("cut words in the transcript");
  await page.keyboard.press("Control+z");
  assert.equal((await head()).id, start.id);
  await page.keyboard.press("Control+Shift+z");
  assert.equal((await head()).id, afterWords.id);
  await page.keyboard.press("Control+z");
  await settle();
  step("undo and redo");

  // Trim: drag the end of a clip. Narrow ones have no edges to grab until you zoom in, so find a
  // cut with a wide clip on both sides.
  const wide = (i) => (start.cuts[i + 1][0] - start.cuts[i][1]) * scale > 60;
  const c = start.cuts.findIndex((_, i) => i > 0 && i < start.cuts.length - 1 && wide(i - 1) && wide(i));
  assert.ok(c > 0, "this project has no cut between two wide clips");
  const cut = start.cuts[c];
  const edge = at(start, cut[1]);
  const drag = async (from, by, alt) => {
    if (alt) await page.keyboard.down("Alt");
    await page.mouse.move(from, mid);
    await page.mouse.down();
    await page.mouse.move(from + by / 2, mid, { steps: 3 });
    await page.mouse.move(from + by, mid, { steps: 3 });
    await page.mouse.up();
    if (alt) await page.keyboard.up("Alt");
  };
  await drag(edge - 2, -18, false);
  now = await head();
  assert.equal(now.version.label, "Trimmed a clip");
  assert.ok(Math.abs(now.removed - start.removed - 18 / scale) < 3, `trimmed ${now.removed - start.removed}, expected ${18 / scale}`);
  const trimmed = now.edl.ops.filter((o) => o.locked);
  assert.ok(trimmed.length >= 1, "a trimmed cut must be locked");
  step("trim a clip edge");
  await page.keyboard.press("Control+z");
  await settle();

  // Slip the clip between the second and third cuts: same length, other footage
  await drag((at(start, start.cuts[c][1]) + at(start, start.cuts[c + 1][0] - 1)) / 2, -8, true);
  now = await head();
  assert.equal(now.version.label, "Slipped a clip");
  assert.equal(now.removed, start.removed);
  assert.notDeepEqual(now.cuts, start.cuts);
  step("slip a clip");
  await page.keyboard.press("Control+z");
  await settle();

  // Split, then remove the clip on the right of it (ripple)
  await page.mouse.click(at(start, 100), box.y + 10);
  const split = await playhead();
  await page.keyboard.press("s");
  now = await head();
  assert.deepEqual(now.edl.splits, [split * now.tpf]);
  await page.mouse.click(at(start, 160), mid);
  await page.keyboard.press("Delete");
  now = await head();
  assert.equal(now.removed, start.removed + start.cuts[0][0] - split);
  step("split and ripple delete");

  // Range, restore, marker, mute
  await page.keyboard.press("Home");
  await page.keyboard.press("i");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("o");
  await page.keyboard.press("Delete");
  const ranged = await head();
  assert.equal(ranged.removed, now.removed + 20);
  step("remove a marked range");
  await page.keyboard.press("m");
  now = await head();
  assert.equal(now.edl.markers.length, 1);
  await page.getByRole("button", { name: /^Mute/ }).first().click();
  now = await head();
  assert.equal(now.edl.mutedAudioTracks.length, 1);
  step("marker and mute");
  await page.getByRole("tab", { name: "Edits" }).click();
  await page.getByRole("button", { name: /^Cuts/ }).click();
  await page.getByRole("button", { name: "Restore all" }).click();
  now = await head();
  assert.equal(now.removed, 0);
  assert.ok(now.edl.ops.some((o) => o.createdBy === "ai" && !o.enabled && /pause/.test(o.reason)));
  step("restore everything, keeping the AI's reasons");

  // History: branch, open an old version, compare; then reload
  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "New branch from here" }).last().click();
  const name = `Try ${start.count}`;
  await page.getByLabel("Branch name").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByText(`, ${name}`).first().waitFor();
  now = await head();
  assert.equal(now.version.branch, name);
  await page.getByRole("button", { name: "Compare" }).first().click();
  await page.getByText(/^Since this version/).waitFor();
  await page.reload();
  await page.waitForSelector("canvas[data-frame]", { timeout: 20000 });
  assert.equal((await head()).id, now.id);
  step("branch, compare and reload");

  // Someone else changes the project: the edit is refused, said so, and the editor recovers
  const other = await page.request.patch(`${url}/api/edls/${now.id}/ops`, {
    data: { label: "Elsewhere", splits: [] },
    headers: { origin: url },
  });
  assert.equal(other.status(), 201);
  const expected = errors.length;
  await page.keyboard.press("m");
  await page.getByText(/Your last change was not saved/).waitFor();
  assert.equal((await head()).version.label, "Elsewhere");
  errors.splice(expected); // the browser logs the refused request
  step("a conflict is reported, not hidden");

  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "Open", exact: true }).last().click();
  await settle();
  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
