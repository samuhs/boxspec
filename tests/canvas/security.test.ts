import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { filesIn, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { call, newPage, openCanvas, openCopies, openDecisions, serveCanvas, tokenOf, type Call } from "./canvas.js";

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

test("a change is refused without the token, from another origin or for another host", async () => {
  const folder = ordersFolder();
  const before = filesIn(folder);
  const { url } = await serveCanvas(folder);
  const token = { "X-Boxspec-Token": tokenOf(url) };
  const { revision } = JSON.parse((await call(url, { headers: token })).body);
  const target = { kind: "element", id: "stock-api" };
  const body = JSON.stringify({ revision, operations: [{ op: "remove", target }] });
  for (const path of ["/api/operations", "/api/undo", "/api/redo"]) {
    const refused: Record<string, string>[] = [
      {},
      { "X-Boxspec-Token": "x" },
      { ...token, Origin: "http://example.com" },
      { ...token, Host: "example.com" },
    ];
    for (const headers of refused) {
      const answer = await call(url, { path, method: "POST", headers, body });
      expect(answer.status, `${path} ${JSON.stringify(headers)}`).toBe(403);
      expect(answer.body).not.toContain("orders-api");
    }
    expect((await call(url, { path, headers: token })).status).toBe(405);
  }
  expect(filesIn(folder)).toEqual(before);
  // The same change, asked for by the canvas.
  const allowed = { path: "/api/operations", method: "POST", headers: { ...token, Origin: new URL(url).origin }, body };
  expect((await call(url, allowed)).status).toBe(200);
});

test("what is not a change, or is too big, is refused", async () => {
  const folder = ordersFolder();
  const before = filesIn(folder);
  const { url } = await serveCanvas(folder);
  const headers = { "X-Boxspec-Token": tokenOf(url) };
  const { revision } = JSON.parse((await call(url, { headers })).body);
  const post = (body: string, path = "/api/operations") => call(url, { path, method: "POST", headers, body });
  const target = { kind: "element", id: "stock-api" };
  const bodies = [
    "",
    "{",
    "null",
    "[]",
    JSON.stringify({ revision }),
    JSON.stringify({ revision, operations: [] }),
    JSON.stringify({ revision, operations: [{ op: "other" }] }),
    JSON.stringify({ revision, operations: [{ op: "remove", target: { kind: "file", id: "x" } }] }),
    JSON.stringify({ revision, operations: [{ op: "set", target, field: "stack" }] }),
    JSON.stringify({ revision, operations: [{ op: "remove", target, path: "/etc/passwd" }] }),
    JSON.stringify({ revision, operations: [{ op: "add", element: { id: "mine", type: "system", name: "a" } }] }),
    JSON.stringify({ revision, operations: [{ op: "add", element: { type: "system", name: "a", items: [] } }] }),
    JSON.stringify({ operations: [{ op: "remove", target }] }),
  ];
  for (const body of bodies) expect((await post(body)).status, body).toBe(400);
  expect((await post("{}", "/api/undo")).status).toBe(400);

  const long = JSON.stringify({ revision, operations: [{ op: "set", target, field: "notes", value: ["x".repeat(2 ** 21)] }] });
  expect(await post(long)).toMatchObject({
    status: 413,
    body: JSON.stringify({ message: "This change is too big for the canvas. Make it in the file." }),
  });
  expect(filesIn(folder)).toEqual(before);
});

test("an export is refused without the token, from another origin or for another host, and takes no path", async () => {
  const folder = ordersFolder();
  const before = filesIn(folder);
  const { url } = await serveCanvas(folder);
  const token = { "X-Boxspec-Token": tokenOf(url) };
  const { revision } = JSON.parse((await call(url, { headers: token })).body);
  const attempt = (headers: Record<string, string>, body = JSON.stringify({ revision })) =>
    call(url, { path: "/api/export", method: "POST", headers, body });
  const refused: Record<string, string>[] = [
    {},
    { "X-Boxspec-Token": "x" },
    { ...token, Origin: "http://example.com" },
    { ...token, Origin: "null" },
    { ...token, Host: "example.com" },
  ];
  for (const headers of refused) expect((await attempt(headers)).status, JSON.stringify(headers)).toBe(403);
  expect((await call(url, { path: "/api/export", headers: token })).status).toBe(405);
  for (const body of ["", "{", "null", "[]", "{}", JSON.stringify({ revision: 1 })]) {
    expect((await attempt(token, body)).status, body).toBe(400);
  }
  expect((await attempt(token, JSON.stringify({ revision, more: "x".repeat(2 ** 21) }))).status).toBe(413);
  const old = await attempt(token, JSON.stringify({ revision: "old" }));
  expect(old).toMatchObject({ status: 409 });
  expect(JSON.parse(old.body).current.revision).toBe(revision);
  expect(filesIn(folder)).toEqual(before);

  // The same call from the canvas. A path in it changes nothing.
  const elsewhere = tempFolder();
  const body = JSON.stringify({ revision, path: elsewhere, folder: elsewhere });
  expect((await attempt({ ...token, Origin: new URL(url).origin }, body)).status).toBe(200);
  expect(filesIn(elsewhere)).toEqual({});
  expect(Object.keys(filesIn(folder)).filter((path) => !path.startsWith("export/"))).toEqual(["orders.boxspec.json"]);
});

test("an export among many changes has all of one of them, and never half", async () => {
  const folder = ordersFolder();
  const { url } = await serveCanvas(folder);
  const headers = { "X-Boxspec-Token": tokenOf(url) };
  const post = (path: string, content: object) => call(url, { path, method: "POST", headers, body: JSON.stringify(content) });
  let { revision } = JSON.parse((await call(url, { headers })).body);
  const stack = (id: string, value: string) => ({ op: "set", target: { kind: "element", id }, field: "stack", value });
  let exports = 0;
  for (let count = 0; count < 12; count++) {
    const operations = [stack("orders-api", `Stack ${count}`), stack("stock-api", `Stack ${count}`)];
    const [saved, exported] = await Promise.all([
      post("/api/operations", { revision, operations }),
      post("/api/export", { revision }),
    ]);
    expect(saved.status).toBe(200);
    expect([200, 409]).toContain(exported.status);
    ({ revision } = JSON.parse(saved.body));
    if (count % 2 === 0) expect((await post("/api/export", { revision })).status).toBe(200);
    if (exported.status !== 200 && count % 2 !== 0) continue;
    exports++;
    const files = filesIn(join(folder, "export"));
    const [one, other] = ["orders-api", "stock-api"].map((name) => /Stack \d+/.exec(files[`systems/${name}.md`]!)?.[0]);
    expect(one).toBe(other);
  }
  expect(exports).toBeGreaterThan(5);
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
  await openDecisions(page);
  const decisions = page.getByRole("list", { name: "Open decisions" }).getByRole("listitem");
  expect(await decisions.allInnerTexts()).toEqual(
    expect.arrayContaining([`Author's question: ${attack}`, `Author's question:\n${attack}\n${attack}`]),
  );
  // A note is only in the texts to copy.
  await openCopies(page);
  await page.getByRole("button", { name: "Copy overview" }).click();
  expect(await page.getByRole("dialog").getByRole("textbox").inputValue()).toContain(`- Business note: ${attack}`);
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
