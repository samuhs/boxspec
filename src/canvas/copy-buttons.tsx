import { useMemo, useState, type ReactNode } from "react";
import { exportDiagram, SYSTEMS_FOLDER, type Diagram, type ExportFile } from "../core/index.js";
import { Dialog } from "./dialog.js";
import { Icon } from "./icon-button.js";

/** A file of the export that can be copied. */
export interface Text extends ExportFile {
  /** Short, and different from the names of the others. */
  name: string;
  isOfSystem: boolean;
}

export function useTexts(diagram: Diagram): Text[] {
  return useMemo(() => {
    const files = exportDiagram(diagram);
    return files.map((file) => ({
      ...file,
      name: shortestName(file, files),
      isOfSystem: file.path.startsWith(`${SYSTEMS_FOLDER}/`),
    }));
  }, [diagram]);
}

/** If the browser does not allow a copy, `byHand` is where the author does it. */
export function useCopy(): { copy: (text: Text) => Promise<boolean>; byHand: ReactNode } {
  const [refused, setRefused] = useState<Text>();
  const copy = async (text: Text) => {
    try {
      await navigator.clipboard.writeText(text.content);
      return true;
    } catch {
      setRefused(text);
      return false;
    }
  };
  const byHand = refused && <ManualCopy name={refused.name} text={refused.content} onClose={() => setRefused(undefined)} />;
  return { copy, byHand };
}

const TEXT_GROUPS = [
  { label: "Text of each system", isOfSystem: true },
  { label: "Text of the whole diagram", isOfSystem: false },
];

/** A list with one button for each file of the export. It stays open, because the author often needs several. */
export function CopyButtons({ texts }: { texts: Text[] }) {
  const { copy, byHand } = useCopy();
  const [copied, setCopied] = useState<Text>();
  return (
    <div className="copy">
      <button type="button" className="primary" popoverTarget="copy-texts">
        <Icon name="copy" />
        <span>Copy</span>
        <Icon name="arrow" />
      </button>
      <div
        id="copy-texts"
        popover="auto"
        className="copy-texts card"
        // Below its button, which goes down when there is a notice above.
        onBeforeToggle={({ currentTarget }) => {
          const { bottom } = currentTarget.parentElement!.getBoundingClientRect();
          currentTarget.style.top = `${bottom + 9}px`;
          currentTarget.style.maxHeight = `calc(100dvh - ${bottom + 21}px)`;
        }}
        onToggle={(event) => event.newState === "open" && setCopied(undefined)}
      >
        {TEXT_GROUPS.map(({ label, isOfSystem }) => {
          const own = texts.filter((text) => text.isOfSystem === isOfSystem);
          if (own.length === 0) return null;
          return (
            <div key={label} role="group" aria-label={label} className="copy-group">
              <p aria-hidden="true">{label}</p>
              {own.map((text) => (
                <button
                  key={text.path}
                  type="button"
                  className={copied?.path === text.path ? "copied" : undefined}
                  title={text.path}
                  onClick={async () => {
                    setCopied(undefined);
                    if (await copy(text)) setCopied(text);
                  }}
                >
                  <Icon name={copied?.path === text.path ? "done" : "copy"} />
                  Copy {text.name}
                </button>
              ))}
            </div>
          );
        })}
        <p role="status">{copied && `Copied ${copied.name}.`}</p>
      </div>
      {byHand}
    </div>
  );
}

function ManualCopy({ name, text, onClose }: { name: string; text: string; onClose: () => void }) {
  return (
    <Dialog title={`Copy ${name}`} onClose={onClose}>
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
    </Dialog>
  );
}

/** The name of the file, without its extension. The folder is only there if a text of the whole diagram has the same name. */
function shortestName({ path }: ExportFile, files: ExportFile[]): string {
  const file = path.replace(/^.*\//, "");
  const isTaken = files.some((other) => other.path === file);
  return (isTaken ? path : file).replace(/\.md$/, "");
}
