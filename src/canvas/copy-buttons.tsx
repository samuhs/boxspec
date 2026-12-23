import { useMemo, useState } from "react";
import { exportDiagram, SYSTEMS_FOLDER, type Diagram, type ExportFile } from "../core/index.js";

/** One button for each file of the export. */
export function CopyButtons({ diagram }: { diagram: Diagram }) {
  const files = useMemo(() => exportDiagram(diagram), [diagram]);
  const [copied, setCopied] = useState<ExportFile>();
  const [refused, setRefused] = useState<ExportFile>();

  const copy = async (file: ExportFile) => {
    setCopied(undefined);
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(file);
    } catch {
      setRefused(file); // The browser did not allow it, so the author copies the text by hand.
    }
  };

  const isOfSystem = (file: ExportFile) => file.path.startsWith(`${SYSTEMS_FOLDER}/`);
  const groups = [
    { label: "Text of each system", files: files.filter(isOfSystem) },
    { label: "Text of the whole diagram", files: files.filter((file) => !isOfSystem(file)) },
  ].filter((group) => group.files.length > 0);
  return (
    <div className="copy">
      <p role="status">{copied && `Copied ${nameOf(copied)}.`}</p>
      {groups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label} className="copy-group">
          {group.files.map((file) => (
            <button key={file.path} type="button" title={file.path} onClick={() => copy(file)}>
              Copy {nameOf(file)}
            </button>
          ))}
        </div>
      ))}
      {refused && <ManualCopy file={refused} onClose={() => setRefused(undefined)} />}
    </div>
  );
}

function ManualCopy({ file, onClose }: { file: ExportFile; onClose: () => void }) {
  return (
    <dialog
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      aria-labelledby="manual-copy"
      onClose={onClose}
    >
      <h2 id="manual-copy">Copy {nameOf(file)}</h2>
      <p>The browser did not allow the copy. The text is selected: copy it with the keyboard.</p>
      <textarea
        ref={(text) => {
          text?.focus();
          text?.select();
        }}
        aria-label="Text to copy"
        readOnly
        value={file.content}
      />
      <button type="button" onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
        Close
      </button>
    </dialog>
  );
}

/** The name of the file, without its folder and extension. */
function nameOf({ path }: ExportFile): string {
  return path.replace(/^.*\//, "").replace(/\.md$/, "");
}
