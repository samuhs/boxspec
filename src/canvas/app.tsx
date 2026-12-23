import { useEffect, useMemo, useState } from "react";
import { parseDiagram } from "../core/index.js";
import type { Snapshot } from "../server/diagram-file.js";
import { loadDiagram } from "./api.js";
import { Sheet } from "./sheet.js";

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  useEffect(() => {
    loadDiagram().then(setSnapshot);
  }, []);
  if (!snapshot) return <p className="loading">Opening the diagram…</p>;
  return <OpenFile snapshot={snapshot} />;
}

function OpenFile({ snapshot }: { snapshot: Snapshot }) {
  const result = useMemo(() => parseDiagram(snapshot.source), [snapshot]);
  useEffect(() => {
    document.title = `${snapshot.name} - boxspec`;
  }, [snapshot]);
  if (!result.ok) return null;
  return <Sheet diagram={result.diagram} file={snapshot.name} />;
}
