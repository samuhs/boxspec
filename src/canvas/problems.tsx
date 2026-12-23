import type { Problem } from "../core/index.js";
import { Notice } from "./notice.js";

/** A file with errors has no drawing. It is fixed outside the canvas. */
export function Problems({ file, problems, onRetry }: { file: string; problems: Problem[]; onRetry: () => void }) {
  return (
    <main className="problems">
      <Notice title={`${file} has ${problems.length === 1 ? "1 error" : `${problems.length} errors`}`}>
        <p>The diagram cannot be shown or edited until they are fixed in the file.</p>
        <ul>
          {problems.map(({ line, column, path, message }, index) => (
            <li key={index}>
              <span className="place">
                Line {line}, column {column}
              </span>{" "}
              {path && <code>{path}</code>}
              <p>{message}</p>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onRetry}>
          Check again
        </button>
      </Notice>
    </main>
  );
}
