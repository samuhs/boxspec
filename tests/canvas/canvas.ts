import { spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { afterAll, expect, onTestFinished, vi } from "vitest";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { main } from "../cli.js";

/** How long to wait for something to happen, on the page or in a file. */
const WAIT = 5_000;

// Longer than the time limit of the page, whose error says what was missing.
vi.setConfig({
  testTimeout: 30_000,
  hookTimeout: 30_000,
  // The same as for the page. A busy disk can take most of a second to save a change.
  expect: { poll: { timeout: WAIT } },
});

/** One browser for all the tests of a file. It starts with the first test that needs it. */
let browser: Promise<Browser> | undefined;
afterAll(async () => (await browser?.catch(() => undefined))?.close());

function launch(): Promise<Browser> {
  return chromium.launch().catch((error: Error) => {
    if (!error.message.includes("Executable doesn't exist")) throw error;
    throw new Error("The canvas tests need Chromium. Install it with: npx playwright install chromium");
  });
}

/** Runs `boxspec open` until its address is in the terminal. The process ends with the test, even if it fails. */
export async function serveCanvas(folder: string, file = "orders.boxspec.json", env: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, [main, "open", file], {
    cwd: folder,
    env: { ...process.env, BROWSER: "none", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const kill = () => child.kill("SIGKILL");
  process.once("exit", kill);
  const closed = new Promise<number | null>((resolve) => child.once("close", (code) => resolve(code)));
  onTestFinished(async () => {
    kill();
    await closed;
    process.off("exit", kill);
  });

  const output = { stdout: "", stderr: "" };
  const url = await addressIn(child, output);
  /** What `Ctrl+C` does. Gives the exit code. */
  const stop = () => {
    child.kill("SIGINT");
    return closed;
  };
  return { url, stop, output };
}

function addressIn(child: ChildProcess, output: { stdout: string; stderr: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    child.stdout!.setEncoding("utf8").on("data", (text: string) => {
      output.stdout += text;
      const url = /http:\S+(?=\n)/.exec(output.stdout)?.[0];
      if (url) resolve(url);
    });
    child.stderr!.setEncoding("utf8").on("data", (text: string) => (output.stderr += text));
    child.once("error", reject);
    child.once("close", (code) => reject(new Error(`boxspec open ended with code ${code}: ${output.stderr}`)));
  });
}

/** A page of its own, closed with the test. */
export async function newPage(options?: BrowserContextOptions): Promise<Page> {
  const context = await (await (browser ??= launch())).newContext(options);
  onTestFinished(() => context.close());
  context.setDefaultTimeout(WAIT);
  return context.newPage();
}

/** Opens a diagram of `folder` in the browser, through the real command. */
export async function openCanvas(
  folder: string,
  file?: string,
): Promise<{ page: Page; url: string; stop(): Promise<number | null> }> {
  const { url, stop } = await serveCanvas(folder, file);
  const page = await newPage();
  await page.goto(url);
  await drawingFitted(page);
  return { page, url, stop };
}

/**
 * The boxes are on the page a moment before the drawing is moved to fit the window, which takes longer
 * on a busy computer. A place measured before that is of nothing.
 */
export async function drawingFitted(page: Page): Promise<void> {
  await page.getByRole("main").waitFor(); // Until then, there is no drawing to look at.
  const isFitted = `(() => {
    const view = document.querySelector(".react-flow__viewport");
    const isStill = !view || document.querySelector("main .notice") !== null; // Without boxes, nothing is fitted.
    return isStill || view.style.transform !== "translate(0px, 0px) scale(1)";
  })()`;
  // Not waitForFunction, which uses "eval" to look again, and the page does not allow it.
  await expect.poll(() => page.evaluate(isFitted)).toBe(true);
}

/** The button of each text is in a list that opens. */
export const openCopies = (page: Page) => page.getByRole("button", { name: "Copy", exact: true }).click();

/** The page shows only how many there are, until the author opens the list. */
export async function openDecisions(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^\d+ open decisions?$/ }).click();
  await page.getByRole("list", { name: "Open decisions" }).waitFor();
}

export interface Call {
  path?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Where to connect to, whatever the "Host" header says. */
  address?: string;
}

/** Without a browser, because it does not let a page choose "Host" or "Origin". */
export function call(url: string, { path = "/api/diagram", method = "GET", headers = {}, body, address = "127.0.0.1" }: Call) {
  return new Promise<{ status: number; body: string; headers: NodeJS.Dict<string | string[]> }>((resolve, reject) => {
    const { port } = new URL(url);
    request({ host: address, port, path, method, headers, agent: false }, (response) => {
      let received = "";
      response.setEncoding("utf8").on("data", (text: string) => (received += text));
      response.on("end", () => resolve({ status: response.statusCode!, body: received, headers: response.headers }));
    })
      .on("error", reject)
      .end(body);
  });
}

export const tokenOf = (url: string) => new URL(url).hash.slice(1);
