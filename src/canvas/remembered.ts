import { useState } from "react";

/** A choice about the page, and not about the diagram, that this browser keeps. */
export function useRemembered(name: string, initial: () => boolean): [boolean, (value: boolean) => void] {
  const key = `boxspec.${name}`;
  const [value, setValue] = useState(() => {
    const saved = attempt(() => localStorage.getItem(key));
    return saved === "true" || (saved !== "false" && initial());
  });
  const change = (next: boolean) => {
    setValue(next);
    attempt(() => localStorage.setItem(key, String(next)));
  };
  return [value, change];
}

/** The browser may not let the page keep anything. Then the choice is only for now. */
function attempt<Result>(use: () => Result): Result | undefined {
  try {
    return use();
  } catch {
    return undefined;
  }
}
