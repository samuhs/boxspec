import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { filesIn, ordersFolder } from "../cli.js";
import { drawingFitted, newPage, openCanvas, serveCanvas, tokenOf } from "./canvas.js";

const LIGHT = "rgb(243, 240, 234)";
const DARK = "rgb(23, 22, 20)";

/** What is behind the page and behind the drawing, which React Flow could give another theme. */
const grounds = (page: Page) =>
  page.evaluate(() =>
    [document.body, document.querySelector(".react-flow__background")?.parentElement ?? document.body].map(
      (part) => getComputedStyle(part).backgroundColor,
    ),
  );
const expectTheme = (page: Page, ground: string) => expect.poll(() => grounds(page)).toEqual([ground, ground]);
/** The theme of what the browser draws itself, such as lists and scroll bars. */
const scheme = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

const chooseTheme = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "Theme", exact: true }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
};
/** From a menu of the header. */
const chooseIn = async (page: Page, menu: string, role: "menuitem" | "menuitemcheckbox" | "menuitemradio", name: string) => {
  await page.getByRole("menuitem", { name: menu, exact: true }).click();
  await page.getByRole("menu", { name: menu, exact: true }).getByRole(role, { name, exact: true }).click();
};
const SETTINGS = "boxspec-settings";
const cookieOf = async (page: Page) => (await page.context().cookies()).find(({ name }) => name === SETTINGS);
const panels = async (page: Page) => [
  await page.getByRole("region", { name: "Shapes", exact: true }).count(),
  await page.getByRole("complementary").count(),
];

test("the theme follows the computer until the author chooses one, and can follow it again", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage({ colorScheme: "dark" });
  await page.goto(url);
  await drawingFitted(page);
  await expectTheme(page, DARK);
  await page.emulateMedia({ colorScheme: "light" });
  await expectTheme(page, LIGHT);

  await chooseTheme(page, "Dark");
  await expectTheme(page, DARK);
  expect(await scheme(page)).toBe("dark");
  await chooseTheme(page, "Light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectTheme(page, LIGHT);
  expect(await scheme(page)).toBe("light");
  await page.getByRole("button", { name: "Theme", exact: true }).click();
  expect(await page.getByRole("menuitemradio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
  expect(await page.getByRole("menuitemradio", { name: "System" }).getAttribute("aria-checked")).toBe("false");
  await page.keyboard.press("Escape");

  // The same choice, in the settings.
  await chooseIn(page, "Settings", "menuitemradio", "System");
  await expectTheme(page, DARK);
});

test("the settings survive another run on another port, change no file, and hold nothing else", async () => {
  const folder = ordersFolder();
  const before = filesIn(folder);
  const first = await serveCanvas(folder);
  const page = await newPage({ colorScheme: "light" });
  await page.goto(first.url);
  await drawingFitted(page);
  await chooseTheme(page, "Dark");
  await chooseIn(page, "View", "menuitemcheckbox", "Grid");
  await expect.poll(() => page.locator(".react-flow__background").count()).toBe(0);
  await page.getByRole("button", { name: "Close shapes" }).click();
  await first.stop();

  const second = await serveCanvas(folder);
  expect(new URL(second.url).port).not.toBe(new URL(first.url).port);
  await page.goto(second.url);
  await drawingFitted(page);
  await expect.poll(() => scheme(page)).toBe("dark");
  expect(await page.locator(".react-flow__background").count()).toBe(0);
  expect(await panels(page)).toEqual([0, 1]);

  const cookie = (await cookieOf(page))!;
  expect(cookie).toMatchObject({ value: "theme=dark&grid=off&palette=closed", domain: "127.0.0.1", path: "/", sameSite: "Strict" });
  expect(cookie.expires).toBeGreaterThan(Date.now() / 1000 + 300 * 24 * 3600);
  for (const { url } of [first, second]) expect(JSON.stringify(await page.context().cookies())).not.toContain(tokenOf(url));
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  expect(filesIn(folder)).toEqual(before);
});

test("the page has the chosen theme before its program runs", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage({ colorScheme: "light" });
  await page.context().addCookies([{ name: SETTINGS, value: "theme=dark", domain: "127.0.0.1", path: "/" }]);
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.goto(url);
  expect(await page.evaluate(() => document.querySelector("#root")!.childElementCount)).toBe(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(DARK);
});

test.each([
  "theme=<script>&grid=maybe&start=&palette=1&panel",
  "%%%",
  "&&==;",
  "constructor=x&__proto__=y&toString=z",
])("a cookie that something else wrote, %s, changes nothing", async (value) => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage({ colorScheme: "light" });
  const complaints: string[] = [];
  page.on("pageerror", (error) => complaints.push(error.message));
  await page.addInitScript((text) => void (document.cookie = `boxspec-settings=${text}; path=/`), value);
  await page.goto(url);
  await drawingFitted(page);
  await expectTheme(page, LIGHT);
  expect(await page.evaluate(() => document.documentElement.hasAttribute("data-theme"))).toBe(false);
  expect(await page.locator(".react-flow__background").count()).toBe(1);
  expect(await panels(page)).toEqual([1, 1]);
  // And it can be replaced.
  await chooseTheme(page, "Dark");
  await expectTheme(page, DARK);
  expect((await cookieOf(page))!.value).toBe("theme=dark");
  expect(complaints).toEqual([]);
});

test("without cookies, the settings work for as long as the page is open", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage({ colorScheme: "light" });
  const complaints: string[] = [];
  page.on("pageerror", (error) => complaints.push(error.message));
  await page.addInitScript(() => {
    const deny = () => {
      throw new Error("denied");
    };
    Object.defineProperty(document, "cookie", { get: deny, set: deny });
  });
  await page.goto(url);
  await drawingFitted(page);
  await chooseTheme(page, "Dark");
  await expectTheme(page, DARK);
  await chooseIn(page, "Settings", "menuitemcheckbox", "Grid");
  await expect.poll(() => page.locator(".react-flow__background").count()).toBe(0);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await expectTheme(page, DARK);
  expect(complaints).toEqual([]);
});

test("the author says how the panels are when the page opens", async () => {
  const { page } = await openCanvas(ordersFolder());
  await page.getByRole("button", { name: "Close fields" }).click();
  await chooseIn(page, "Settings", "menuitemradio", "Both open");
  expect(await panels(page)).toEqual([1, 0]); // It is about the next time.
  await page.reload();
  await drawingFitted(page);
  expect(await panels(page)).toEqual([1, 1]);
  await chooseIn(page, "Settings", "menuitemradio", "Both closed");
  await page.reload();
  await drawingFitted(page);
  expect(await panels(page)).toEqual([0, 0]);
  await chooseIn(page, "View", "menuitemcheckbox", "Fields panel");
  await chooseIn(page, "Settings", "menuitemradio", "As I left them");
  await page.reload();
  await drawingFitted(page);
  expect(await panels(page)).toEqual([1, 1]);
});

test("two pages keep each other's settings, and take the theme when the author comes back", async () => {
  const folder = ordersFolder();
  const before = readFileSync(join(folder, "orders.boxspec.json"), "utf8");
  const { page, url } = await openCanvas(folder);
  const other = await page.context().newPage();
  await other.goto(url);
  await drawingFitted(other);
  await chooseTheme(page, "Dark");
  await chooseIn(other, "View", "menuitemcheckbox", "Grid");
  expect((await cookieOf(page))!.value).toBe("theme=dark&grid=off");
  await other.evaluate(() => dispatchEvent(new Event("focus")));
  await expectTheme(other, DARK);
  expect(readFileSync(join(folder, "orders.boxspec.json"), "utf8")).toBe(before);
});
