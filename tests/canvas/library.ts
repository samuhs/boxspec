import type { Diagram } from "../../src/core/index.js";

// A made-up public library, about as big as a real project that an agent draws: many arrows go to a few boxes, and
// some endpoints have their logic beside them. Nothing has a place, so the page chooses all of them.

type Items = Record<string, "endpoint" | "component">;

const system = (id: string, project: string | undefined, items: Items = {}) => ({
  id,
  type: "system",
  name: id,
  ...(project && { project }),
  ...(Object.keys(items).length > 0 && {
    items: Object.entries(items).map(([name, type]) => ({ id: `${id}.${name}`, type, name })),
  }),
});
const resource = (id: string, type: "database" | "queue", project: string) => ({ id, type, name: id, project });

const elements = [
  system("reader-app", "front"),
  system("staff-desk", "front"),
  system("kiosk", "front"),
  system("gateway", "core", { "GET /books": "endpoint", "POST /loans": "endpoint", "POST /returns": "endpoint", "GET /me": "endpoint" }),
  system("catalog-api", "core", { "GET /search": "endpoint", "PUT /books": "endpoint", Indexer: "component" }),
  system("loans-api", "core", { "POST /loans": "endpoint", "POST /returns": "endpoint", FinePolicy: "component", LoanStore: "component", Reminders: "component" }),
  system("members-api", "core", { "GET /members": "endpoint", "POST /cards": "endpoint" }),
  system("reports", "data", { Nightly: "component" }),
  system("importer", "data"),
  resource("catalog-db", "database", "core"),
  resource("loans-db", "database", "core"),
  resource("members-db", "database", "core"),
  resource("events", "queue", "core"),
  resource("warehouse", "database", "data"),
  ...["mail-service", "sms-service", "payments", "maps", "isbn-registry", "publisher-feed", "city-login", "print-shop", "archive", "status-page"].map((id) =>
    system(id, undefined),
  ),
];

const relations = [
  ["reader-app", "gateway.GET /books"],
  ["reader-app", "gateway.POST /loans"],
  ["reader-app", "gateway.GET /me"],
  ["reader-app", "city-login"],
  ["staff-desk", "gateway.POST /returns"],
  ["staff-desk", "catalog-api.PUT /books"],
  ["staff-desk", "members-api.POST /cards"],
  ["staff-desk", "city-login"],
  ["kiosk", "gateway.POST /loans"],
  ["kiosk", "gateway.POST /returns"],
  ["kiosk", "print-shop"],
  ["gateway.GET /books", "catalog-api.GET /search"],
  ["gateway.POST /loans", "loans-api.POST /loans"],
  ["gateway.POST /returns", "loans-api.POST /returns"],
  ["gateway.GET /me", "members-api.GET /members"],
  ["gateway", "status-page"],
  ["catalog-api.GET /search", "catalog-db"],
  ["catalog-api.PUT /books", "catalog-db"],
  ["catalog-api.PUT /books", "isbn-registry"],
  ["catalog-api.Indexer", "events"],
  ["loans-api.POST /loans", "loans-api.LoanStore"],
  ["loans-api.POST /returns", "loans-api.FinePolicy"],
  ["loans-api.POST /loans", "members-api.GET /members"],
  ["loans-api.LoanStore", "loans-db"],
  ["loans-api.FinePolicy", "payments"],
  ["loans-api.Reminders", "mail-service"],
  ["loans-api.Reminders", "sms-service"],
  ["loans-api", "events"],
  ["members-api.GET /members", "members-db"],
  ["members-api.POST /cards", "members-db"],
  ["members-api.POST /cards", "print-shop"],
  ["reports.Nightly", "loans-db"],
  ["reports.Nightly", "warehouse"],
  ["reports.Nightly", "mail-service"],
  ["reports", "archive"],
  ["importer", "publisher-feed"],
  ["importer", "catalog-api.PUT /books"],
  ["importer", "events"],
  ["importer", "maps"],
];

/** The logic of three endpoints: each step with its form, and what comes after it. */
const logic: Record<string, [form: string, text: string][]> = {
  "gateway.POST /loans": [
    ["rectangle", "read the card"],
    ["diamond", "card valid?"],
    ["rectangle", "ask for a new card"],
    ["rectangle", "forward the loan"],
    ["circle", "done"],
  ],
  "loans-api.POST /loans": [
    ["rectangle", "find the member"],
    ["diamond", "has open fines?"],
    ["rectangle", "refuse with 409"],
    ["diamond", "copy available?"],
    ["rectangle", "put on the waiting list"],
    ["rectangle", "save the loan"],
    ["rectangle", "publish loan.created"],
    ["circle", "done"],
  ],
  "loans-api.POST /returns": [
    ["rectangle", "find the loan"],
    ["diamond", "late?"],
    ["rectangle", "compute the fine"],
    ["rectangle", "close the loan"],
    ["triangle", "next in line"],
    ["circle", "done"],
  ],
};

const steps = Object.entries(logic).flatMap(([from, all]) => all.map(([shape, text], index) => ({ id: `${from} ${index}`, shape, text, project: "core" })));
const flows = Object.entries(logic).flatMap(([from, all]) => [
  [from, `${from} 0`],
  ...all.slice(1).map((_, index) => [`${from} ${index}`, `${from} ${index + 1}`, all[index]![0] === "diamond" ? "no" : ""]),
  // Each question also goes past its next step, and what was refused goes to the end.
  ...all.flatMap(([form], index) => (form === "diamond" ? [[`${from} ${index}`, `${from} ${index + 2}`, "yes"]] : [])),
  [`${from} 2`, `${from} ${all.length - 1}`],
]);

const arrow = ([from, to, label]: string[], index: number) => ({ id: `${label === undefined ? "r" : "f"}${index}`, from, to, ...(label && { label }) });

/** The arrows of a drawing with this shape, or without a choice. */
export function library(fields: object = {}): Diagram {
  return JSON.parse(
    JSON.stringify({
      formatVersion: 1,
      name: "Library",
      projects: ["front", "core", "data"].map((id) => ({ id, name: id })),
      elements,
      relations: relations.map((ends, index) => ({ ...arrow(ends, index), protocol: index % 3 === 0 ? "HTTPS" : undefined })),
      shapes: steps,
      flows: flows.map(([from, to, label = ""], index) => arrow([from!, to!, label], index)),
      ...fields,
    }),
  );
}
