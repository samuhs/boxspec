import { useSyncExternalStore } from "react";

/**
 * What can be chosen about the page. None of it is about the diagram. The first one of each is how it starts.
 * `start` is how the two panels are when the page opens, and "last" is as the author left them.
 */
const CHOICES = {
  theme: ["system", "light", "dark"],
  grid: ["on", "off"],
  start: ["last", "open", "closed"],
  /** How the author left each panel. Before that, it depends on the size of the window. */
  palette: ["unknown", "open", "closed"],
  panel: ["unknown", "open", "closed"],
} as const;

type Name = keyof typeof CHOICES;
export type Settings = { [One in Name]: (typeof CHOICES)[One][number] };

/**
 * A cookie, because every run of `boxspec open` is at another port. For what else a browser keeps, that is another
 * site, but a cookie of 127.0.0.1 is the same for all ports. Other programs of this computer can read and write it,
 * so it has only these choices, and is read as something that anyone could have written. theme.js reads it too.
 */
const COOKIE = "boxspec-settings";
/** In seconds. No browser keeps one for longer. */
const LIFETIME = 400 * 24 * 60 * 60;

let settings = read() ?? parse("");
const listeners = new Set<() => void>();
show();
// So that a choice in use never gets too old.
if (Object.keys(chosenIn(settings)).length > 0) write();
// Another page may have changed them.
addEventListener("focus", () => take(read()));

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings);
}

export const getSettings = () => settings;

export function changeSettings(changes: Partial<Settings>): void {
  take({ ...(read() ?? settings), ...changes });
  write();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function take(next: Settings | undefined): void {
  if (!next || Object.keys(CHOICES).every((name) => next[name as Name] === settings[name as Name])) return;
  settings = next;
  show();
  for (const listener of listeners) listener();
}

function show(): void {
  const { theme } = settings;
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** Undefined if there are none, or if the browser does not let the page keep anything. */
function read(): Settings | undefined {
  try {
    const own = document.cookie.split("; ").find((cookie) => cookie.startsWith(`${COOKIE}=`));
    return own === undefined ? undefined : parse(own.slice(COOKIE.length + 1));
  } catch {
    return undefined;
  }
}

/** Only what can be chosen gets in. Everything else is as it starts. */
function parse(text: string): Settings {
  const written = new URLSearchParams(text);
  const entries = Object.entries(CHOICES).map(([name, choices]) => [
    name,
    choices.find((choice) => choice === written.get(name)) ?? choices[0],
  ]);
  return Object.fromEntries(entries) as Settings;
}

/** Without what is as it starts. */
function chosenIn(all: Settings): Record<string, string> {
  return Object.fromEntries(Object.entries(CHOICES).flatMap(([name, [first]]) => {
    const value = all[name as Name];
    return value === first ? [] : [[name, value]];
  }));
}

function write(): void {
  try {
    const value = new URLSearchParams(chosenIn(settings)).toString();
    document.cookie = `${COOKIE}=${value}; Path=/; Max-Age=${LIFETIME}; SameSite=Strict`;
  } catch {
    // Then they are only for now.
  }
}
