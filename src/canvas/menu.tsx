import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon, shownKeys, Tip, type IconName } from "./icon-button.js";
import "./menu.css";

interface MenuEntry {
  label: string;
  onChoose: () => void;
  /** The keys that do the same, such as "Mod+Z". */
  keys?: string;
  /** It stays in the menu, so that the author always finds it in the same place. */
  isDisabled?: boolean;
  /** For what is on or off. */
  isOn?: boolean;
  /** Whether choosing it leaves the others of its group. */
  isOneOf?: boolean;
}

export interface MenuGroup {
  /** What its entries are, if they do not say it. */
  label?: string;
  entries: MenuEntry[];
}

export interface MenuSpec {
  name: string;
  groups: MenuGroup[];
}

/** Where the keyboard goes when a menu opens. With the mouse, it stays in the button. */
type Start = "first" | "last" | undefined;

/** One stop for Tab. The arrows go from one menu to another, and into them. */
export function MenuBar({ label, menus }: { label: string; menus: MenuSpec[] }) {
  const bar = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [open, setOpen] = useState<{ index: number; start: Start }>();
  const close = () => setOpen(undefined);
  useCloseOutside(bar, open !== undefined, close);

  const goTo = (index: number) => {
    const next = (index + menus.length) % menus.length;
    setCurrent(next);
    buttonsIn(bar.current!)[next]?.focus();
    return next;
  };
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const isInside = open?.index === index;
    const show = (at: number, start: Start) => setOpen({ index: goTo(at), start });
    const leaveFor = (at: number) => {
      close();
      goTo(at);
    };
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step) isInside ? show(index + step, "first") : goTo(index + step);
    else if (event.key === "Home") leaveFor(0);
    else if (event.key === "End") leaveFor(menus.length - 1);
    else if (event.key === "ArrowDown") show(index, "first");
    else if (event.key === "ArrowUp") show(index, "last");
    else if (event.key === "Escape" && isInside) close();
    else {
      const found = isLetter(event) ? menus.findIndex(({ name }) => startsWith(name, event.key)) : -1;
      if (found < 0) return;
      leaveFor(found);
    }
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div ref={bar} className="menu-bar" role="menubar" aria-label={label}>
      {menus.map(({ name, groups }, index) => {
        const isOpen = open?.index === index;
        return (
          <div key={name} className="menu-place" role="none">
            <button
              type="button"
              role="menuitem"
              className="menu-name"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              tabIndex={index === current ? 0 : -1}
              onFocus={() => setCurrent(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              onClick={(event) => {
                event.currentTarget.focus(); // Safari does not do it.
                // A key also ends in a click, without a button of the mouse.
                setOpen(isOpen ? undefined : { index, start: event.detail === 0 ? "first" : undefined });
              }}
              // With one open, the mouse only has to pass over the others.
              onPointerEnter={({ pointerType }) => {
                if (pointerType !== "mouse" || !open || isOpen) return;
                goTo(index);
                setOpen({ index, start: undefined });
              }}
            >
              {name}
            </button>
            {isOpen && (
              <MenuList
                key={open.start}
                label={name}
                groups={groups}
                start={open.start}
                onClose={(isLeaving) => {
                  if (!isLeaving) goTo(index);
                  close();
                }}
                onSide={(step) => setOpen({ index: goTo(index + step), start: "first" })}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

interface ButtonProps extends MenuSpec {
  icon: IconName;
}

/** An icon that opens a menu of its own. */
export function MenuButton({ name, groups, icon }: ButtonProps) {
  const place = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ start: Start }>();
  const close = () => setOpen(undefined);
  useCloseOutside(place, open !== undefined, close);
  const button = () => buttonsIn(place.current!)[0]!;
  return (
    <div ref={place} className="menu-place">
      <button
        type="button"
        className="icon-button menu-name"
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={open !== undefined}
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(open ? undefined : { start: event.detail === 0 ? "first" : undefined });
        }}
        onKeyDown={(event) => {
          const start = ({ ArrowDown: "first", ArrowUp: "last" } as const)[event.key as "ArrowDown"];
          if (start) setOpen({ start });
          else if (event.key === "Escape" && open) close();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <Icon name={icon} />
        <span className="icon-text" aria-hidden="true">
          {name}
        </span>
        {!open && <Tip>{name}</Tip>}
      </button>
      {open && (
        <MenuList
          key={open.start}
          label={name}
          groups={groups}
          start={open.start}
          onClose={(isLeaving) => {
            if (!isLeaving) button().focus();
            close();
          }}
        />
      )}
    </div>
  );
}

function buttonsIn(place: HTMLElement): HTMLElement[] {
  return [...place.querySelectorAll<HTMLElement>(".menu-name")];
}

/** A press outside, or the keyboard somewhere else. */
function useCloseOutside(place: { current: HTMLElement | null }, isOpen: boolean, close: () => void) {
  const last = useRef(close);
  useEffect(() => void (last.current = close));
  useEffect(() => {
    if (!isOpen) return;
    const onAny = ({ target }: Event) => {
      if (!place.current?.contains(target as Node)) last.current();
    };
    // Before anything else hears of them, because the drawing keeps them for itself.
    addEventListener("pointerdown", onAny, true);
    addEventListener("focusin", onAny, true);
    return () => {
      removeEventListener("pointerdown", onAny, true);
      removeEventListener("focusin", onAny, true);
    };
  }, [place, isOpen]);
}

interface ListProps {
  label: string;
  groups: MenuGroup[];
  start: Start;
  /** `isLeaving` says that the keyboard goes on to something else, and not back to the button. */
  onClose: (isLeaving?: boolean) => void;
  /** To the menu before or after, if there is one. */
  onSide?: (step: number) => void;
}

function MenuList({ label, groups, start, onClose, onSide }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const entries = () => [...list.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")];
  useLayoutEffect(() => {
    const menu = list.current!;
    // In a narrow or low window, all of it is still inside.
    const { left, top, width } = menu.getBoundingClientRect();
    menu.style.maxHeight = `${innerHeight - top - 8}px`;
    menu.style.translate = `${Math.min(0, innerWidth - 8 - left - width)}px`;
    if (start) entries().at(start === "first" ? 0 : -1)?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") return onClose(true); // The browser goes on from here.
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === "Escape") onClose();
    else if (side) onSide?.(side);
    else if (event.key === "ArrowDown") all[(at + 1) % all.length]?.focus();
    else if (event.key === "ArrowUp") all.at(at - 1)?.focus();
    else if (event.key === "Home") all[0]?.focus();
    else if (event.key === "End") all.at(-1)?.focus();
    else {
      if (!isLetter(event)) return;
      [...all.slice(at + 1), ...all.slice(0, at + 1)].find(({ textContent }) => startsWith(textContent!, event.key))?.focus();
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div ref={list} role="menu" aria-label={label} className="menu card" onKeyDown={onKeyDown}>
      {groups
        .filter((group) => group.entries.length > 0)
        .map(({ label, entries }, index) => (
          <div key={index} role="group" className="menu-group" aria-labelledby={label && `${id}-${index}`}>
            {label && (
              <p id={`${id}-${index}`} role="presentation">
                {label}
              </p>
            )}
            {entries.map((entry, position) => (
              <Entry key={position} entry={entry} onClose={onClose} />
            ))}
          </div>
        ))}
    </div>
  );
}

function Entry({ entry, onClose }: { entry: MenuEntry; onClose: () => void }) {
  const { label, onChoose, keys, isDisabled, isOn, isOneOf } = entry;
  const canBeOn = isOn !== undefined;
  return (
    <button
      type="button"
      role={canBeOn ? (isOneOf ? "menuitemradio" : "menuitemcheckbox") : "menuitem"}
      className="menu-entry"
      tabIndex={-1}
      aria-checked={isOn}
      aria-disabled={isDisabled}
      aria-keyshortcuts={keys?.replace("Mod", "Control").replace("Del", "Delete")}
      title={label.length > 34 ? label : undefined}
      onPointerMove={({ pointerType, currentTarget }) => {
        if (pointerType === "mouse" && document.activeElement !== currentTarget) currentTarget.focus({ preventScroll: true });
      }}
      onKeyDown={(event) => {
        // Space changes what is on or off without closing the menu.
        if (event.key !== " " || !canBeOn) return;
        event.preventDefault();
        if (!isDisabled) onChoose();
      }}
      onClick={() => {
        if (isDisabled) return;
        onClose(); // First, because the choice may take the keyboard somewhere else.
        onChoose();
      }}
    >
      <span className="menu-mark">{isOn && <Icon name={isOneOf ? "dot" : "done"} />}</span>
      <span className="menu-label">{label}</span>
      {keys && <kbd aria-hidden="true">{shownKeys(keys)}</kbd>}
    </button>
  );
}

function isLetter({ key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean {
  return key.length === 1 && key !== " " && !ctrlKey && !metaKey && !altKey;
}

function startsWith(text: string, start: string): boolean {
  return text.toLowerCase().startsWith(start.toLowerCase());
}
