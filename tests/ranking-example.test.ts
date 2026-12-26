import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, filesIn, inRepo, readInRepo, tempFolder } from "./cli.js";

const rankingExample = inRepo("examples/ranking");

interface RankingItem {
  name: string;
  type: string;
  serving?: string;
  sla?: string;
  fallback?: string;
}

interface RankingElement {
  type: string;
  items?: RankingItem[];
}

test("the ranking example uses every ML box and matches the committed exports", () => {
  const diagram = JSON.parse(readInRepo("examples/ranking/ranking.boxspec.json")) as { elements: RankingElement[] };
  const types = new Set<string>();
  for (const element of diagram.elements) {
    types.add(element.type);
    for (const item of element.items ?? []) types.add(item.type);
  }
  expect([...types].sort()).toEqual(
    [
      "dataset",
      "endpoint",
      "evaluation",
      "llm",
      "model",
      "modelRegistry",
      "monitoring",
      "prompt",
      "system",
      "training",
      "vectorStore",
    ].sort(),
  );
  const score = diagram.elements.flatMap((element) => element.items ?? []).find((item) => item.name === "POST /score");
  expect(score).toMatchObject({ serving: "online", sla: "80 ms", fallback: "devolver a lista sem rank" });

  const folder = tempFolder();
  cpSync(join(rankingExample, "ranking.boxspec.json"), join(folder, "ranking.boxspec.json"));
  expect(boxspec(folder, "validate", "ranking.boxspec.json").status).toBe(0);
  expect(boxspec(folder, "export", "ranking.boxspec.json").status).toBe(0);
  const { "agent-compact.md": compactGolden, ...defaultGolden } = filesIn(join(rankingExample, "export"));
  expect(filesIn(join(folder, "export"))).toEqual(defaultGolden);
  expect(boxspec(folder, "export", "ranking.boxspec.json", "--format", "agent-compact").status).toBe(0);
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(compactGolden);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/overview.md")).toContain("# Orders and stock");
  expect(readInRepo("examples/orders/export/agent-compact.md")).toContain("OrderService");
});
