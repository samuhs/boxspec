import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { parseDiagramForCanvas } from "../core/index.js";
import * as server from "./api.js";
import { Notice } from "./notice.js";
import { Problems } from "./problems.js";
import { Session } from "./session.js";
import { Sheet } from "./sheet.js";
import { Unsaved } from "./unsaved.js";

export function App() {
  const [session] = useState(() => new Session(server));
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const { snapshot, source, failure } = state;
  useEffect(() => {
    void session.load();
    // Another address in this same tab is another diagram, or the right address. The browser does not load the page again.
    const listening = new AbortController();
    const { signal } = listening;
    addEventListener("hashchange", () => location.reload(), { signal });
    addEventListener("focus", session.check, { signal });
    document.addEventListener("visibilitychange", () => document.hidden || void session.check(), { signal });
    // The browser asks before it closes the page.
    addEventListener("beforeunload", (event) => session.hasUnsaved() && event.preventDefault(), { signal });
    return () => listening.abort();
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
  return (
    <div className="page">
      <Unsaved session={session} state={state} />
      <OpenFile session={session} file={snapshot.name} source={source} />
    </div>
  );
}

function OpenFile({ session, file, source }: { session: Session; file: string; source: string }) {
  const result = useMemo(() => parseDiagramForCanvas(source), [source]);
  useEffect(() => {
    document.title = `${file} - Open BoxSpec`;
  }, [file]);
  if (!result.ok) return <Problems file={file} problems={result.problems} onRetry={session.load} />;
  return <Sheet diagram={result.diagram} file={file} session={session} />;
}
