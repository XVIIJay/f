// Reads what the editor's preview really shows and plays. Driven by backend/scripts/preview_check.py.
// Usage: node preview.browser.cjs URL PROJECT_ID parity|scrub  (needs Playwright with Chromium)
const { chromium } = require("playwright");

/** Barcode of every output frame, reached one at a time with the arrow key. */
async function stills(page) {
  await page.keyboard.press("Home");
  await page.waitForTimeout(500);
  return page.evaluate(async () => {
    const canvas = document.querySelector("canvas[data-frame]");
    const g = canvas.getContext("2d");
    const read = () => {
      const { width: w, height: h } = canvas;
      const row = g.getImageData(0, Math.round((50 / 180) * h), w, 1).data;
      let n = 0;
      for (let bit = 0; bit < 16; bit++)
        if (row[Math.round(((bit + 0.5) / 16) * w) * 4] > 140) n |= 1 << bit;
      return n;
    };
    const seen = [read()];
    const lane = () => document.querySelector('canvas[role="img"]');
    const last = () => Number(canvas.dataset.out) === Number(lane().dataset.length) - 1;
    for (;;) {
      const before = canvas.dataset.out;
      // The position in the finished video changes even while the picture is held.
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      const limit = performance.now() + 3000;
      while (
        (canvas.dataset.out === before || canvas.dataset.out === "") &&
        performance.now() < limit &&
        !(last() && canvas.dataset.out === before)
      )
        await new Promise((r) => setTimeout(r, 0));
      if (canvas.dataset.out === before) return seen; // the end
      seen.push(read());
    }
  });
}

/** Everything sent to the speakers, and which picture was up at each screen refresh. */
async function playback(page, seconds) {
  await page.keyboard.press("Home");
  await page.waitForTimeout(500);
  await page.keyboard.press("Space");
  await page.waitForTimeout(seconds * 1000);
  await page.keyboard.press("k");
  return page.evaluate(() => {
    const { sounds, pictures } = window.__heard;
    const first = sounds[0].when;
    const last = sounds.at(-1);
    const all = new Float32Array(Math.round((last.when - first) * 48000) + last.data.length);
    for (const s of sounds) all.set(s.data, Math.round((s.when - first) * 48000));
    let text = "";
    const bytes = new Uint8Array(all.buffer);
    for (let i = 0; i < bytes.length; i += 32768)
      text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { audio: btoa(text), pictures: pictures.map(([t, f]) => [t - first, f]) };
  });
}

/** Drag the playhead and time how soon the picture follows. */
async function scrub(page) {
  const ruler = page.locator('canvas[role="img"]');
  const box = await ruler.boundingBox();
  await page.mouse.move(box.x + 5, box.y + 12);
  await page.mouse.down();
  const result = await page.evaluate(
    async ({ x, y, width }) => {
      const lane = document.querySelector('canvas[role="img"]');
      const canvas = document.querySelector("canvas[data-frame]");
      const go = (at) =>
        lane.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x + at, clientY: y + 12 }));
      const refresh = () => new Promise(requestAnimationFrame);
      const sweep = async (from, to, count) => {
        let drawn = 0;
        let last = canvas.dataset.frame;
        const started = performance.now();
        for (let i = 0; i <= count; i++) {
          go(from + ((to - from) * i) / count);
          await refresh();
          if (canvas.dataset.frame !== last) drawn++;
          last = canvas.dataset.frame;
        }
        const seconds = (performance.now() - started) / 1000;
        return { refreshes: count / seconds, pictures: drawn / seconds };
      };
      const jumps = async (count, seed) => {
        const first = [];
        const exact = [];
        for (let i = 0; i < count; i++) {
          seed = (seed * 48271) % 2147483647;
          const before = canvas.dataset.frame;
          const t = performance.now();
          go(10 + (seed % Math.floor(width - 20)));
          while (canvas.dataset.frame === before && performance.now() - t < 3000)
            await new Promise((r) => setTimeout(r, 0));
          first.push(performance.now() - t);
          while (canvas.dataset.frame !== lane.dataset.playhead && performance.now() - t < 3000)
            await new Promise((r) => setTimeout(r, 0));
          exact.push(performance.now() - t);
        }
        const stats = (times) => {
          times.sort((a, b) => a - b);
          return { median: times[count >> 1], p95: times[Math.floor(count * 0.95)] };
        };
        return { firstPictureMs: stats(first), exactPictureMs: stats(exact) };
      };
      return {
        jumps: await jumps(60, 7),
        fullSweep: await sweep(5, width - 5, 240),
        slowDrag: await sweep(width * 0.4, width * 0.5, 240),
        slowDragBack: await sweep(width * 0.5, width * 0.4, 240),
      };
    },
    box,
  );
  await page.mouse.up();
  return result;
}

(async () => {
  const [url, project, mode] = process.argv.slice(2);
  const browser = await chromium.launch({
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const heard = (window.__heard = { sounds: [], pictures: [] });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when) {
      if (!heard.sounds.length) {
        const look = () => {
          const canvas = document.querySelector("canvas[data-frame]");
          heard.pictures.push([this.context.currentTime, Number(canvas.dataset.out)]);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }
      heard.sounds.push({ when, data: this.buffer.getChannelData(0).slice() });
      return start.call(this, when);
    };
  });
  await page.goto(`${url}/p/${project}`);
  await page.waitForSelector("canvas[data-frame]", { timeout: 20000 });
  await page.waitForTimeout(1000);
  const result =
    mode === "scrub"
      ? await scrub(page)
      : { played: await playback(page, 15), stills: await stills(page) };
  console.log(JSON.stringify({ ...result, errors }));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
