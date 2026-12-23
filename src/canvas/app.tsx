import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { parseDiagram } from "../core/index.js";
import { Notice } from "./notice.js";
import { Problems } from "./problems.js";
import { Session } from "./session.js";
import { Sheet } from "./sheet.js";

export function App() {
  const [session] = useState(() => new Session());
  const { snapshot, source, failure } = useSyncExternalStore(session.subscribe, session.getState);
  useEffect(() => {
    void session.load();
    // The author may paste the right address in this same tab, which does not load the page again.
    addEventListener("hashchange", session.load);
    return () => removeEventListener("hashchange", session.load);
  }, [session]);

  if (failure) {
    return (
      <main>
        <Notice title="The diagram could not be opened.">
          <p>{failure}</p>
          <button type="button" onClick={session.load}>
            Try again
          </button>
        </Notice>
      </main>
    );
  }
  if (!snapshot) return <p className="loading">Opening the diagram…</p>;
  return <OpenFile session={session} file={snapshot.name} source={source} />;
}

function OpenFile({ session, file, source }: { session: Session; file: string; source: string }) {
  const result = useMemo(() => parseDiagram(source), [source]);
  useEffect(() => {
    document.title = `${file} - boxspec`;
  }, [file]);
  if (!result.ok) return <Problems file={file} problems={result.problems} onRetry={session.load} />;
  return <Sheet diagram={result.diagram} file={file} session={session} />;
}
