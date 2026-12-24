import { useEffect, useId, useRef } from "react";
import { Icon, IconButton } from "./icon-button.js";
import type { Exported, Session } from "./session.js";

/** Writes the export beside the diagram, as the command does, and says what happened below the button. */
export function ExportButton({ session, exported }: { session: Session; exported: Exported | undefined }) {
  const button = useRef<HTMLButtonElement>(null);
  const isWorking = exported?.outcome === "working";
  const close = () => {
    session.closeExport();
    button.current?.focus(); // What had the keyboard is gone.
  };
  // A menu can start it too. From here on, Escape closes the result.
  useEffect(() => {
    if (isWorking && document.activeElement?.closest("[role=menubar]")) button.current?.focus();
  }, [isWorking]);
  return (
    <div
      className="export"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !exported || isWorking) return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={button}
        type="button"
        title="Write the files beside the diagram"
        aria-busy={isWorking}
        onClick={session.exportFiles}
      >
        <Icon name="export" />
        <span>Export</span>
      </button>
      {/* It is always here, because a screen reader only announces what changes in a place that it knows. */}
      <div role="status">{exported && !isWorking && <Result exported={exported} onClose={close} />}</div>
    </div>
  );
}

function Result({ exported, onClose }: { exported: Exclude<Exported, { outcome: "working" }>; onClose: () => void }) {
  const id = useId();
  return (
    // A click on it, such as to copy the folder, keeps the keyboard here, where Escape closes it.
    <section className="export-result card" aria-label="Export" aria-describedby={id} tabIndex={-1}>
      <div id={id}>
        {exported.outcome === "refused" ? (
          <p className="refusal">{exported.reason}</p>
        ) : (
          <>
            <h2>{headingOf(exported.count)}</h2>
            {exported.count > 0 && <p className="export-folder">{exported.folder}</p>}
            {exported.isBehind && <p>What changed after that is not in these files. Export again to include it.</p>}
            {exported.isLineLeft && (
              <p>
                The quick text that is typed was not applied, so it is not in these files. Apply it and export again to
                include it.
              </p>
            )}
            {exported.warnings.length > 0 && (
              <ul aria-label="Files of an earlier export">
                {exported.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <IconButton icon="close" label="Close export result" tip="left" onClick={onClose} />
    </section>
  );
}

function headingOf(count: number): string {
  if (count === 0) return "The diagram has no systems. Nothing was exported.";
  return count === 1 ? "1 file written." : `${count} files written.`;
}
