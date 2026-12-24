/**
 * Rebuilds docs/images/demo.gif, demo.mp4, social-preview.png and social-preview@2x.png
 * from the real Open BoxSpec app. Run from the repository root after `npm ci && npm run build`.
 *
 *   node docs/images/src/generate.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
const images = join(here, "..");
const work = mkdtempSync(join(tmpdir(), "boxspec-images-"));
const diagramFolder = "/tmp/orders";
rmSync(diagramFolder, { recursive: true, force: true });
mkdirSync(diagramFolder);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function startApp() {
  const child = spawn(process.execPath, [join(repo, "dist/cli/main.js"), "open", join(diagramFolder, "orders.boxspec.json")], {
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
  await context.addCookies([{ name: "boxspec-settings", value: "theme=light", url }]);
  const page = await context.newPage();
  try {
    await run(page, context);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function typeLine(page, text) {
  const line = page.locator("#quick-text");
  await line.click();
  await line.fill("");
  await page.keyboard.type(text, { delay: 28 });
  await sleep(280);
  await page.keyboard.press("Enter");
}

async function runFlow(page, url, { record }) {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.getByText("This diagram is empty.").waitFor();
  await sleep(record ? 1500 : 200);

  await typeLine(page, "orders-api: Python, FastAPI");
  await page.getByRole("group", { name: /System orders-api/ }).waitFor();
  await sleep(record ? 1500 : 200);

  await page.keyboard.press("Enter");
  await typeLine(page, "POST /orders");
  await page.getByRole("group", { name: /Endpoint POST \/orders/ }).waitFor();
  await sleep(record ? 1200 : 200);

  await page.keyboard.press("Enter");
  await typeLine(page, "in: sku string*, coupon string?");
  await page.getByText(/Set input of endpoint POST \/orders/).waitFor();
  await sleep(record ? 1500 : 200);

  await page.getByRole("group", { name: /Endpoint POST \/orders/ }).click();
  await page.keyboard.press("Enter");
  await typeLine(page, "step valida estoque");
  await page.getByRole("group", { name: /Rectangle valida estoque/ }).waitFor();
  await sleep(record ? 1500 : 200);

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await typeLine(page, "stock-api: Go");
  await page.getByRole("group", { name: /System stock-api/ }).waitFor();
  await page.keyboard.press("Enter");
  await typeLine(page, "GET /stock/{sku}");
  await page.getByRole("group", { name: /Endpoint GET \/stock/ }).waitFor();
  await page.getByRole("button", { name: "Fit View" }).click();
  await sleep(record ? 800 : 200);

  await page.getByRole("button", { name: "Link two boxes" }).click();
  await sleep(record ? 400 : 100);
  await page.getByRole("group", { name: /Endpoint POST \/orders/ }).click();
  await sleep(record ? 350 : 100);
  await page.getByRole("group", { name: /Endpoint GET \/stock/ }).click();
  await page.getByRole("group", { name: /Relation from orders-api POST \/orders/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fit View" }).click();
  await sleep(record ? 1500 : 250);

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("region", { name: "Export" }).getByText("files written.").waitFor();
  await sleep(record ? 1500 : 250);
}

async function recordDemo(url) {
  const videoDir = join(work, "video");
  mkdirSync(videoDir);
  await withPage(
    url,
    { recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } } },
    async (page) => {
      await runFlow(page, url, { record: true });
      const markdown = readFileSync(join(diagramFolder, "export/systems/orders-api.md"), "utf8");
      const viewer = join(work, "markdown-viewer.html");
      const html = readFileSync(join(here, "markdown-viewer.html"), "utf8").replace(
        '<pre id="md"></pre>',
        `<pre id="md">${escapeHtml(markdown)}</pre>`,
      );
      writeFileSync(viewer, html);
      await page.goto(pathToFileURL(viewer).href, { waitUntil: "load" });
      await sleep(2500);
    },
  );
  const recorded = execFileSync("bash", ["-lc", `ls -1 ${videoDir}/*.webm`], { encoding: "utf8" }).trim();
  return recorded;
}

function escapeHtml(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function encodeDemo(webm) {
  const mp4 = join(images, "demo.mp4");
  const gif = join(images, "demo.gif");
  const palette = join(work, "palette.png");
  execFileSync(
    "ffmpeg",
    ["-y", "-ss", "2.2", "-i", webm, "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-movflags", "+faststart", mp4],
    { stdio: "inherit" },
  );
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      mp4,
      "-vf",
      "fps=8,scale=960:-1:flags=lanczos,palettegen=max_colors=96:stats_mode=diff",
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
      "fps=8,scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
      gif,
    ],
    { stdio: "inherit" },
  );
}

async function captureApp(url) {
  const shot = join(here, "app-capture.png");
  await withPage(url, {}, async (page) => {
    await runFlow(page, url, { record: false });
    await page.getByRole("button", { name: "Close export result" }).click();
    await page.getByRole("button", { name: "Close shapes" }).click();
    await page.getByRole("button", { name: "Close fields" }).click();
    await page.getByRole("button", { name: "Fit View" }).click();
    await page.mouse.move(20, 20);
    await sleep(300);
    const full = join(work, "app-full.png");
    await page.screenshot({ path: full });
    execFileSync("ffmpeg", ["-y", "-i", full, "-vf", "crop=1120:360:80:250", "-update", "1", shot], { stdio: "inherit" });
  });
  return shot;
}

async function renderSocial() {
  const html = pathToFileURL(join(here, "social-preview.html")).href;
  const browser = await chromium.launch({ headless: true });
  for (const [scale, name] of [
    [1, "social-preview.png"],
    [2, "social-preview@2x.png"],
  ]) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 640 },
      deviceScaleFactor: scale,
    });
    const page = await context.newPage();
    await page.goto(html, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(images, name), clip: { x: 0, y: 0, width: 1280, height: 640 } });
    await context.close();
  }
  await browser.close();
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
    await captureApp(url2);
    await renderSocial();
  } finally {
    app2.child.kill("SIGINT");
  }
} finally {
  app.child.kill("SIGINT");
  rmSync(work, { recursive: true, force: true });
}
