import { expect, test } from "vitest";
import { block, boxspec, decidedFiles, exportedFiles, header, tempFolder, writeDiagram } from "./cli.js";

test("systems and endpoints show their requirements as the author wrote them", () => {
  const files = decidedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        requirements: [
          { name: "p95", value: "200 ms" },
          { name: "disponibilidade", value: "99,9%, *sem* feriados" },
        ],
        items: [
          { id: "e", type: "endpoint", name: "GET /", requirements: [{ name: "volume", value: "50 req/s" }] },
          { id: "f", type: "endpoint", name: "POST /", requirements: [] },
        ],
      },
    ],
  });
  const facts = "Status: build\nRequirements: p95 200 ms; disponibilidade 99,9%, *sem* feriados";
  expect(files["systems/orders.md"]).toBe(
    `# Orders\n${header}\n\n${facts}\n\n## Build\n### GET /\n- Protocol: HTTP\n- Requirements: volume 50 req/s\n\n### POST /\n- Protocol: HTTP\n`,
  );
  expect(block(files["overview.md"], "### Orders")).toBe(`### Orders\n${facts}`);
});

test("the requirement of an endpoint prevails there, and the one of the system applies to the rest", () => {
  const files = exportedFiles({
    elements: [
      { id: "a", type: "system", name: "Shop", requirements: [{ name: "p95", value: "1 s" }] },
      {
        id: "b",
        type: "system",
        name: "Orders",
        requirements: [
          { name: "P95 ", value: "200 ms" },
          { name: "availability", value: "99.9%" },
        ],
        items: [
          {
            id: "fast",
            type: "endpoint",
            name: "GET /fast",
            requirements: [
              { name: "volume", value: "50 req/s" },
              { name: "p95", value: "20 ms" },
            ],
          },
          { id: "plain", type: "endpoint", name: "GET /plain" },
          { id: "tool", type: "tool", name: "find" },
        ],
      },
    ],
    relations: ["fast", "plain", "tool", "b"].map((to) => ({ id: `to-${to}`, from: "a", to })),
  });

  const orders = files["systems/orders.md"];
  expect(orders).toContain("\nStatus: build\nRequirements: P95  200 ms; availability 99.9%\n");
  expect(block(orders, "### GET /fast")).toBe(
    "### GET /fast\n- Protocol: HTTP\n- Requirements: volume 50 req/s; p95 20 ms",
  );
  expect(block(orders, "### GET /plain")).toBe("### GET /plain\n- Protocol: HTTP");

  // The other system cannot open this file, so the contract has everything that applies to its target.
  for (const path of ["systems/shop.md", "systems/orders.md", "overview.md"]) {
    const requirements = (target: string) =>
      block(files[path], `### Shop -> Orders${target}`)?.split("\n").filter((line) => line.includes("Requirements"));
    expect(requirements(" GET /fast")).toEqual(["- Requirements: volume 50 req/s; p95 20 ms; availability 99.9%"]);
    expect(requirements(" GET /plain")).toEqual(["- Requirements: P95  200 ms; availability 99.9%"]);
    expect(requirements(" find")).toEqual(["- Requirements: P95  200 ms; availability 99.9%"]);
    expect(requirements("")).toEqual(["- Requirements: P95  200 ms; availability 99.9%"]);
  }
});

/** The messages of a diagram that must be invalid. */
function errorsOf(diagram: object): string {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stdout, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  return stderr;
}

test("the same requirement twice in one element is an error, because only one value can apply", () => {
  const twice = [
    { name: "p95", value: "200 ms" },
    { name: "volume", value: "1 req/s" },
    { name: " P95", value: "1 s" },
  ];
  const errors = errorsOf({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        requirements: twice,
        items: [{ id: "e", type: "endpoint", name: "GET /", requirements: twice }],
      },
    ],
  });
  const message = (owner: string) =>
    `${owner}.requirements[2].name: This is the same requirement as ${owner}.requirements[0]. Keep only one of them.`;
  expect(errors).toContain(message("elements[0]"));
  expect(errors).toContain(message("elements[0].items[0]"));
  expect(errors).toContain("2 errors found.");
});
