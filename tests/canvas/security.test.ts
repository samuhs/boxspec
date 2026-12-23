import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { filesIn, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { newPage, openCanvas, serveCanvas } from "./canvas.js";

interface Call {
  path?: string;
  method?: string;
  headers?: Record<string, string>;
  /** Where to connect to, whatever the "Host" header says. */
  address?: string;
}

/** Without a browser, because it does not let a page choose "Host" or "Origin". */
function call(url: string, { path = "/api/diagram", method = "GET", headers = {}, address = "127.0.0.1" }: Call) {
  return new Promise<{ status: number; body: string; headers: NodeJS.Dict<string | string[]> }>((resolve, reject) => {
    const { port } = new URL(url);
    request({ host: address, port, path, method, headers, agent: false }, (response) => {
      let body = "";
      response.setEncoding("utf8").on("data", (text: string) => (body += text));
      response.on("end", () => resolve({ status: response.statusCode!, body, headers: response.headers }));
    })
      .on("error", reject)
      .end();
  });
}

const tokenOf = (url: string) => new URL(url).hash.slice(1);

test("the api refuses a call without the token, from another origin or for another host", async () => {
  const folder = ordersFolder();
  const { url } = await serveCanvas(folder);
  const { origin, port } = new URL(url);
  const token = { "X-Boxspec-Token": tokenOf(url) };

  const allowed = await call(url, { headers: { ...token, Origin: origin } });
  const bytes = readFileSync(join(folder, "orders.boxspec.json"));
  expect(allowed.status).toBe(200);
  expect(JSON.parse(allowed.body)).toEqual({
    name: "orders.boxspec.json",
    source: bytes.toString(),
    revision: createHash("sha256").update(bytes).digest("hex"),
  });

  const refused: Call[] = [
    {},
    { headers: { "X-Boxspec-Token": "" } },
    { headers: { "X-Boxspec-Token": `${tokenOf(url).slice(0, -1)}!` } },
    { path: `/api/diagram?token=${tokenOf(url)}` },
    { headers: { ...token, Origin: "http://example.com" } },
    { headers: { ...token, Origin: "null" } },
    { headers: { ...token, Origin: `http://localhost:${port}` } },
    { headers: { ...token, Host: `example.com:${port}` } },
    { headers: { ...token, Host: "127.0.0.1" } },
    { headers: { ...token, Host: `example.com:${port}` }, path: "/" },
  ];
  for (const attempt of refused) {
    const { status, body } = await call(url, attempt);
    expect({ status, body: JSON.parse(body) }, JSON.stringify(attempt)).toEqual({
      status: 403,
      body: { message: "boxspec does not accept this address. Open the one that it shows in the terminal." },
    });
  }
});

test("only this computer can reach the server", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const others = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter(({ internal, family }) => !internal && family === "IPv4")
    .map(({ address }) => address);
  for (const address of ["::1", ...others]) {
    await expect(call(url, { path: "/", address }), address).rejects.toThrow();
  }
});

test("the server gives only the canvas and the diagram", async () => {
  const folder = ordersFolder();
  writeDiagram(folder, "secret", "secret.txt");
  const { url } = await serveCanvas(folder);
  const headers = { "X-Boxspec-Token": tokenOf(url) };
  const paths = [
    "/secret.txt",
    "/../cli/main.js",
    "/..%2fcli%2fmain.js",
    "/%2e%2e/cli/main.js",
    "/assets/../../cli/main.js",
    "//etc/passwd",
    "/api/other",
    `/api/diagram/../../${folder}/secret.txt`,
  ];
  for (const path of paths) expect((await call(url, { path, headers })).status, path).toBe(404);
  for (const method of ["POST", "PUT", "DELETE"]) {
    expect((await call(url, { method, headers })).status, method).toBe(405);
  }
  // What is not even an address does not stop the server.
  await call(url, { path: "//", headers });
  expect((await call(url, { headers })).status).toBe(200);
});

test("author text is shown as text", async () => {
  const attack = '<img src=x onerror="document.title=`attacked`">';
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: attack,
    objective: attack,
    questions: [attack, `${attack}\n${attack}`],
    elements: [
      {
        id: attack,
        type: "system",
        name: attack,
        stack: attack,
        items: [{ id: "c", type: "component", name: attack, responsibility: attack, notes: [attack] }],
      },
      { id: "db", type: "database", name: attack, technology: attack, owner: attack },
    ],
    relations: [{ id: `r${attack}`, from: "c", to: "db", protocol: attack, notes: [attack], scenarios: [attack] }],
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.getByRole("heading", { name: attack }).waitFor();
  const decisions = page.getByRole("list", { name: "Open decisions" }).getByRole("listitem");
  expect(await decisions.allInnerTexts()).toEqual(
    expect.arrayContaining([`Author's question: ${attack}`, `Author's question:\n${attack}\n${attack}`]),
  );
  // A note is only in the texts to copy.
  await page.getByRole("button", { name: "Copy overview" }).click();
  expect(await page.getByRole("textbox").inputValue()).toContain(`- Business note: ${attack}`);
  expect(await page.locator("img").count()).toBe(0);
  expect(await page.title()).toBe("test.boxspec.json - boxspec");
});

test("nothing is requested outside 127.0.0.1", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage();
  const requested: string[] = [];
  const complaints: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  page.on("console", (message) => complaints.push(message.text()));
  page.on("pageerror", (error) => complaints.push(error.message));
  await page.goto(url);
  await page.getByRole("group", { name: "System orders-api, build" }).waitFor();
  await page.waitForLoadState("networkidle");
  expect(requested.length).toBeGreaterThan(3);
  expect(requested.filter((address) => new URL(address).origin !== new URL(url).origin)).toEqual([]);
  // The security policy of the page blocks everything else, and nothing in it goes against that policy.
  const policy = (await call(url, { path: "/" })).headers["content-security-policy"];
  expect(policy).toContain("default-src 'none'");
  expect(policy).not.toContain("unsafe");
  expect(complaints).toEqual([]);
});

test("a page that cannot read the diagram says why", async () => {
  const folder = ordersFolder();
  const { url } = await serveCanvas(folder);
  const page = await newPage();
  await page.goto(new URL(url).origin);
  await page.getByText("Open the one that it shows in the terminal.").waitFor();

  // The right address in the same tab, which the browser does not load again.
  await page.goto(url);
  await page.getByRole("heading", { name: "Orders and stock" }).waitFor();

  rmSync(join(folder, "orders.boxspec.json"));
  await page.reload();
  await page.getByText("Cannot read orders.boxspec.json: the file does not exist. Check the path.").waitFor();
  expect(filesIn(folder)).toEqual({});
});
