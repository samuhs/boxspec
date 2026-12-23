import { useCallback, useEffect, useMemo, useState } from "react";
import { parseDiagram } from "../core/index.js";
import type { Snapshot } from "../server/diagram-file.js";
import { loadDiagram } from "./api.js";
import { Notice } from "./notice.js";
import { Problems } from "./problems.js";
import { Sheet } from "./sheet.js";

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failure, setFailure] = useState<string>();
  const load = useCallback(() => {
    setFailure(undefined);
    loadDiagram().then(setSnapshot, (error: Error) => setFailure(error.message));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    // The author may paste the right address in this same tab, which does not load the page again.
    addEventListener("hashchange", load);
    return () => removeEventListener("hashchange", load);
  }, [load]);

  if (failure) {
    return (
      <main>
        <Notice title="The diagram could not be opened.">
          <p>{failure}</p>
          <button type="button" onClick={load}>
            Try again
          </button>
        </Notice>
      </main>
    );
  }
  if (!snapshot) return <p className="loading">Opening the diagram…</p>;
  return <OpenFile snapshot={snapshot} onReload={load} />;
}

function OpenFile({ snapshot, onReload }: { snapshot: Snapshot; onReload: () => void }) {
  const result = useMemo(() => parseDiagram(snapshot.source), [snapshot]);
  useEffect(() => {
    document.title = `${snapshot.name} - boxspec`;
  }, [snapshot]);
  if (!result.ok) return <Problems file={snapshot.name} problems={result.problems} onRetry={onReload} />;
  return <Sheet diagram={result.diagram} file={snapshot.name} />;
}
