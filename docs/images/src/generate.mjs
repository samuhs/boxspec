/**
 * Rebuilds docs/images/demo.gif, demo.mp4 and the light and dark hero screenshots
 * from the real Open BoxSpec app. Run from the repository root after `npm ci && npm run build`.
 *
 *   node docs/images/src/generate.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
const images = join(here, "..");
const work = mkdtempSync(join(tmpdir(), "boxspec-images-"));
const diagramFolder = "/tmp/shop";
rmSync(diagramFolder, { recursive: true, force: true });
mkdirSync(diagramFolder);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function startApp() {
  const child = spawn(process.execPath, [join(repo, "dist/cli/main.js"), "open", join(diagramFolder, "shop.boxspec.json")], {
    cwd: repo,
    env: { ...process.env, BROWSER: "none" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const ready = new Promise((resolve, reject) => {
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (text) => {
      out += text;
      const url = /http:\S+(?=\n)/.exec(out)?.[0];
      if (url) resolve(url);
    });
    child.stderr.setEncoding("utf8").on("data", (text) => {
      if (text.trim()) process.stderr.write(text);
    });
    child.once("error", reject);
    child.once("close", (code) => reject(new Error(`open ended with ${code}`)));
  });
  return { child, ready };
}

async function withPage(url, options, run) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    deviceScaleFactor: 1,
    ...options,
  });
  const theme = options.colorScheme === "dark" ? "dark" : "light";
  await context.addCookies([{ name: "boxspec-settings", value: `theme=${theme}`, url }]);
  const page = await context.newPage();
  try {
    await run(page, context);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function dragShape(page, name, x, y) {
  const button = page.getByRole("region", { name: "Shapes" }).getByRole("button", { name, exact: true });
  const from = await button.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 14 });
  await page.mouse.up();
}

async function widen(page, name, key) {
  const handle = page.getByRole("separator", { name, exact: true });
  await handle.focus();
  for (let step = 0; step < 4; step++) {
    await page.keyboard.press(`Shift+${key}`);
    await sleep(120);
  }
}

async function fillColumn(page, index, name, type, key) {
  await page.getByRole("button", { name: "Add to Columns", exact: true }).click();
  await page.getByLabel(`Columns ${index} name`, { exact: true }).fill(name);
  await page.getByLabel(`Columns ${index} type`, { exact: true }).fill(type);
  await page.getByLabel(`Columns ${index} key`, { exact: true }).selectOption(key);
}

async function runFlow(page, url, { record }) {
  const pause = record ? 1400 : 150;
  await page.goto(url, { waitUntil: "networkidle" });
  await page.getByText("This diagram is empty.").waitFor();
  await page.getByRole("region", { name: "Generic" }).waitFor();
  await sleep(record ? 1800 : 150);

  await dragShape(page, "Rectangle", 620, 280);
  await page.getByRole("group", { name: /Rectangle/ }).waitFor();
  await page.keyboard.press("Escape");
  await sleep(pause);

  await widen(page, "Resize shapes", "ArrowRight");
  await sleep(record ? 800 : 100);
  await widen(page, "Resize fields", "ArrowLeft");
  await sleep(pause);

  await dragShape(page, "Table", 640, 470);
  await page.locator("#new-name").waitFor();
  await page.locator("#new-name").fill("events");
  await page.keyboard.press("Enter");
  await page.getByRole("group", { name: /Shared table events/ }).waitFor();
  await page.getByRole("group", { name: /Shared table events/ }).click({ position: { x: 24, y: 16 } });
  await fillColumn(page, 1, "event_id", "string", "PK");
  await fillColumn(page, 2, "order_id", "string", "FK");
  await page.getByLabel("Source kind", { exact: true }).selectOption("warehouse");
  await page.getByLabel("Source location", { exact: true }).fill("bigquery: shop.analytics.events");
  await page.keyboard.press("Enter");
  await page.getByText("warehouse: bigquery: shop.analytics.events").waitFor();
  await sleep(record ? 2200 : 200);

  await page.getByRole("group", { name: /Rectangle/ }).focus();
  await page.keyboard.press("Delete");
  await page.getByRole("group", { name: /Shared table events/ }).focus();
  await page.keyboard.press("Delete");
  await page.getByText("This diagram is empty.").waitFor();
  await page.getByRole("banner").getByLabel("Diagram kind", { exact: true }).selectOption("experiment");
  await page.getByRole("region", { name: "Experiment" }).waitFor();
  await sleep(record ? 1600 : 250);

  await showHero(page, url);
  await sleep(record ? 1800 : 250);
}

async function recordDemo(url) {
  const videoDir = join(work, "video");
  mkdirSync(videoDir);
  await withPage(
    url,
    { recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } } },
    async (page) => {
      await runFlow(page, url, { record: true });
    },
  );
  const recorded = execFileSync("bash", ["-lc", `ls -1 ${videoDir}/*.webm`], { encoding: "utf8" }).trim();
  return recorded;
}

function encodeDemo(webm) {
  const mp4 = join(images, "demo.mp4");
  const gif = join(images, "demo.gif");
  const palette = join(work, "palette.png");
  execFileSync(
    "ffmpeg",
    ["-y", "-ss", "0.4", "-i", webm, "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-movflags", "+faststart", mp4],
    { stdio: "inherit" },
  );
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      mp4,
      "-vf",
      "fps=6,scale=900:-1:flags=lanczos,palettegen=max_colors=64:stats_mode=diff",
      "-update",
      "1",
      palette,
    ],
    { stdio: "inherit" },
  );
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      mp4,
      "-i",
      palette,
      "-lavfi",
      "fps=6,scale=900:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
      gif,
    ],
    { stdio: "inherit" },
  );
}

function resetDiagram() {
  writeFileSync(join(diagramFolder, "shop.boxspec.json"), `${JSON.stringify({ formatVersion: 1, name: "shop", elements: [] }, null, 2)}\n`);
}

function heroDiagram() {
  const diagram = JSON.parse(readFileSync(join(repo, "examples/orders/orders.boxspec.json"), "utf8"));
  diagram.elements.push({
    id: "events",
    type: "table",
    name: "events",
    columns: [
      { name: "event_id", type: "string", key: "PK" },
      { name: "order_id", type: "string", key: "FK" },
    ],
    source: { kind: "warehouse", location: "bigquery: shop.analytics.events" },
  });
  diagram.layout.events = { x: 860, y: 180 };
  return `${JSON.stringify(diagram, null, 2)}\n`;
}

async function showHero(page, url) {
  writeFileSync(join(diagramFolder, "shop.boxspec.json"), heroDiagram());
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    localStorage.removeItem("boxspec-palette-width");
    localStorage.removeItem("boxspec-panel-width");
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("group", { name: /System orders-api/ }).waitFor();
  await page.getByRole("group", { name: /Shared table events/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fit View" }).click();
  await sleep(300);
  await page.getByRole("button", { name: "Fit View" }).click();
  await page.mouse.move(8, 8);
  await sleep(400);
}

async function captureHeroes(url) {
  for (const theme of ["light", "dark"]) {
    await withPage(url, { colorScheme: theme }, async (page) => {
      await showHero(page, url);
      await page.screenshot({ path: join(images, `open-boxspec-${theme}.png`) });
    });
  }
}

const app = startApp();
try {
  const url = await app.ready;
  const webm = await recordDemo(url);
  encodeDemo(webm);
  app.child.kill("SIGINT");
  rmSync(diagramFolder, { recursive: true, force: true });
  mkdirSync(diagramFolder);
  const app2 = startApp();
  const url2 = await app2.ready;
  try {
    await captureHeroes(url2);
  } finally {
    app2.child.kill("SIGINT");
  }
} finally {
  app.child.kill("SIGINT");
  rmSync(work, { recursive: true, force: true });
}
