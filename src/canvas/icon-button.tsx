import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

/** Lines on a square of 20, for what the page can do. The drawings of the boxes are apart. */
const ICONS = {
  shapes: <path d="M3 4.500h14v11H3zM8 4.500v11M4.900 7.300h1.200M4.900 9.800h1.200" />,
  fields: <path d="M3 4.500h14v11H3zM12 4.500v11M13.900 7.300h1.200M13.900 9.800h1.200" />,
  undo: <path d="M7 4 3.500 7.500 7 11M3.500 7.500H12a4.250 4.250 0 0 1 0 8.500H7.500" />,
  redo: <path d="M13 4l3.500 3.500L13 11M16.500 7.500H8a4.250 4.250 0 0 0 0 8.500h4.500" />,
  select: <path d="M5 3.500l10.500 6.200-4.700 1.200-2.400 4.300z" />,
  pan: (
    <path d="M10 3v14M3 10h14M8 5l2-2 2 2M8 15l2 2 2-2M5 8l-2 2 2 2M15 8l2 2-2 2" />
  ),
  link: <path d="M3 12h4v4H3zM13 4h4v4h-4zM7 14h3V6h3" />,
  paint: <path d="M4 3.500h10.500v4H4zM14.500 5.500H17v4.500h-7v2.500M8.700 12.500h2.600v4.500H8.700z" />,
  style: <path d="M3.500 6h6M13.500 6h3M3.500 14h3M10.500 14h6M9.500 4h4v4h-4zM6.500 12h4v4h-4z" />,
  rename: <path d="M4 16l.7-3.200L13 4.500l2.500 2.500-8.300 8.300zM11.300 6.200l2.500 2.500" />,
  collapse: <path d="M4 10h12M7 3.500l3 3 3-3M7 16.500l3-3 3 3" />,
  expand: <path d="M4 10h12M7 6l3-3 3 3M7 14l3 3 3-3" />,
  remove: <path d="M4 5.500h12M8 5.500V3.500h4v2M5.500 5.500l.7 11h7.600l.7-11M8.500 8.500v5M11.500 8.500v5" />,
  close: <path d="M5 5l10 10M15 5 5 15" />,
  zoomOut: <path d="M5 10h10" />,
  zoomIn: <path d="M5 10h10M10 5v10" />,
  fit: <path d="M4 7.500V4h3.500M12.500 4H16v3.500M16 12.500V16h-3.500M7.500 16H4v-3.500" />,
  keyboard: <path d="M2.500 5.500h15v9h-15zM5.500 8.500h.01M8.500 8.500h.01M11.500 8.500h.01M14.500 8.500h.01M6.500 11.500h7" />,
  search: <path d="M13 13l3.500 3.500M9 14A5 5 0 1 0 9 4a5 5 0 0 0 0 10z" />,
  copy: <path d="M7 7h9v9.500H7zM13 7V3.500H4V13h3" />,
  export: <path d="M10 3v9M6.500 8.500 10 12l3.500-3.500M3.500 12.500V16h13v-3.500" />,
  import: <path d="M3 15.500v-11h5l1.500 2H17v9zM10 13.500v-4.500M7.800 11.200 10 9l2.200 2.200" />,
  folder: <path d="M3 15.500v-11h5l1.500 2H17v9z" />,
  file: <path d="M5 3h6.500L15 6.500V17H5zM11.500 3v3.500H15M7.500 10h5M7.500 13h5" />,
  done: <path d="M4 10.500l4 4 8-9" />,
  arrow: <path d="M6 8l4 4 4-4" />,
  dot: <circle cx="10" cy="10" r="3.500" fill="currentColor" stroke="none" />,
  light: (
    <path d="M10 13.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM10 2.500v1M10 16.500v1M2.500 10h1M16.500 10h1M4.700 4.700l.7.7M14.600 14.600l.7.7M4.700 15.300l.7-.7M14.600 5.400l.7-.7" />
  ),
  dark: <path d="M16.300 12A6.800 6.800 0 0 1 8 3.700a6.800 6.800 0 1 0 8.300 8.300z" />,
  system: <path d="M3 4.500h14v9H3zM7.500 16.500h5M10 13.500v3" />,
  // The parts of the fields.
  contract: <path d="M3.500 7H16M12.500 3.500 16 7l-3.500 3.500M16.500 13.500H4M7.500 10.500l-3.500 3 3.500 3.500" />,
  behavior: <path d="M10 6v4.300l2.800 1.700M10 16.800a6.800 6.800 0 1 0 0-13.600 6.800 6.800 0 0 0 0 13.600z" />,
  requirements: <path d="M3.500 5.500 5 7l2.500-3M3.500 13.500 5 15l2.500-3M10.500 6h6M10.500 14h6" />,
  notes: <path d="M3.500 4h13v9.500H9L5.500 16.500v-3h-2zM6.500 7.300h7M6.500 10.200h4.500" />,
  general: <path d="M3.500 4v5.500l7.200 7.200 5.800-5.800L9.300 3.700zM6.800 7.200h.01" />,
  technology: <path d="M10 3.200 17 7l-7 3.800L3 7zM3.500 10.300 10 13.800l6.500-3.500M3.500 13.300 10 16.800l6.500-3.500" />,
  noteOf: <path d="M4 4.500h12v8.500H9.500L6 16v-3H4z" />,
};

export type IconName = keyof typeof ICONS;

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Keys such as "Mod+Shift+Z", as they are on the keyboard of the author. */
export function shownKeys(keys: string): string {
  if (!isMac) return keys.replace("Mod", "Ctrl");
  return keys.replace(/^Mod\+(Shift\+)?/, (_, shift) => (shift ? "⇧⌘" : "⌘"));
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> {
  icon: IconName;
  /** Its name, which is also what shows when the mouse or the keyboard is at it. */
  label: string;
  /** The key that does the same, such as "Mod+Z". */
  shortcut?: string;
  /** A word of the name, shown beside the icon in a wide window. */
  text?: string;
  /** Where the name shows, if below would be outside the window. */
  tip?: "below" | "above" | "left" | "corner";
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ icon, label, shortcut, text, tip = "below", ...rest }: Props) {
  return (
    <button type="button" className="icon-button" aria-label={label} {...rest}>
      <Icon name={icon} />
      {text && (
        <span className="icon-text" aria-hidden="true">
          {text}
        </span>
      )}
      <Tip at={tip}>
        {label}
        {shortcut && <kbd>{shownKeys(shortcut)}</kbd>}
      </Tip>
    </button>
  );
}

/** The name of a button that has only an icon, for the eyes. */
export function Tip({ at = "below", children }: { at?: Props["tip"]; children: ReactNode }) {
  return (
    <span className={`tip ${at}`} aria-hidden="true">
      {children}
    </span>
  );
}
