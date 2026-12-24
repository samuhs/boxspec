import { useMemo, useState } from "react";
import { exportDiagram, SYSTEMS_FOLDER, type Diagram, type ExportFile } from "../core/index.js";
import { Icon } from "./icon-button.js";

/** A list with one button for each file of the export. It stays open, because the author often needs several. */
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

  const nameOf = (file: ExportFile) => shortestName(file, files);
  const isOfSystem = (file: ExportFile) => file.path.startsWith(`${SYSTEMS_FOLDER}/`);
  const groups = [
    { label: "Text of each system", files: files.filter(isOfSystem) },
    { label: "Text of the whole diagram", files: files.filter((file) => !isOfSystem(file)) },
  ].filter((group) => group.files.length > 0);
  return (
    <div className="copy">
      <button type="button" className="primary" popoverTarget="copy-texts">
        <Icon name="copy" />
        Copy
        <Icon name="arrow" />
      </button>
      <div
        id="copy-texts"
        popover="auto"
        className="copy-texts card"
        // Below its button, which goes down when there is a notice above.
        onBeforeToggle={({ currentTarget }) => {
          const { bottom } = currentTarget.parentElement!.getBoundingClientRect();
          currentTarget.style.top = `${bottom + 15}px`;
          currentTarget.style.maxHeight = `calc(100dvh - ${bottom + 27}px)`;
        }}
        onToggle={(event) => event.newState === "open" && setCopied(undefined)}
      >
        {groups.map((group) => (
          <div key={group.label} role="group" aria-label={group.label} className="copy-group">
            <p aria-hidden="true">{group.label}</p>
            {group.files.map((file) => (
              <button
                key={file.path}
                type="button"
                className={copied?.path === file.path ? "copied" : undefined}
                title={file.path}
                onClick={() => copy(file)}
              >
                <Icon name={copied?.path === file.path ? "done" : "copy"} />
                Copy {nameOf(file)}
              </button>
            ))}
          </div>
        ))}
        <p role="status">{copied && `Copied ${nameOf(copied)}.`}</p>
      </div>
      {refused && <ManualCopy name={nameOf(refused)} text={refused.content} onClose={() => setRefused(undefined)} />}
    </div>
  );
}

function ManualCopy({ name, text, onClose }: { name: string; text: string; onClose: () => void }) {
  return (
    <dialog
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      aria-labelledby="manual-copy"
      onClose={onClose}
    >
      <h2 id="manual-copy">Copy {name}</h2>
      <p>The browser did not allow the copy. The text is selected: copy it with the keyboard.</p>
      <textarea
        ref={(area) => {
          area?.focus();
          area?.select();
        }}
        onCopy={(event) => {
          const { selectionStart, selectionEnd, value } = event.currentTarget;
          if (selectionStart > 0 || selectionEnd < value.length) return;
          // The browser changes the line breaks of what it shows here. The export keeps those of the author.
          event.clipboardData.setData("text/plain", text);
          event.preventDefault();
        }}
        aria-label="Text to copy"
        readOnly
        value={text}
      />
      <button type="button" onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
        Close
      </button>
    </dialog>
  );
}

/** The name of the file, without its extension. The folder is only there if a text of the whole diagram has the same name. */
function shortestName({ path }: ExportFile, files: ExportFile[]): string {
  const file = path.replace(/^.*\//, "");
  const isTaken = files.some((other) => other.path === file);
  return (isTaken ? path : file).replace(/\.md$/, "");
}
