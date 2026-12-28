import type { Text } from "./copy-buttons.js";
import { LINE_SHAPES, type Diagram } from "../core/index.js";
import { labelOf, saving, THE_DIAGRAM } from "./fields.js";
import type { MenuGroup, MenuSpec } from "./menu.js";
import type { Session } from "./session.js";
import { changeSettings, type Settings } from "./settings.js";
import type { BoxActions, MouseMode } from "./toolbar.js";
import { afterFrame } from "./view.js";
import type { ZoomActions } from "./zoom.js";

/** What the menus of the header can do. */
export interface MenuActions {
  session: Session;
  diagram: Diagram;
  /** Whether nothing can be changed until a problem is solved. */
  isStopped: boolean;
  settings: Settings;
  texts: Text[];
  onCopy: (text: Text) => void;
  onDetails: () => void;
  onNaming: () => void;
  /** What is selected, and what can be done to it. */
  selected: string | undefined;
  actions: BoxActions | undefined;
  mode: MouseMode;
  onMode: (mode: MouseMode) => void;
  hasPalette: boolean;
  onPalette: (isOpen: boolean) => void;
  hasPanel: boolean;
  onPanel: (isOpen: boolean) => void;
  /** Undefined without any. */
  hasDecisions: boolean | undefined;
  onDecisions: (isOpen: boolean) => void;
  zoom: ZoomActions;
  onImport: () => void;
  onHelp: (what: Help) => void;
}

export type Help = "shortcuts" | "begin";

const THEMES = { system: "System", light: "Light", dark: "Dark" };
const STARTS = { last: "As I left them", open: "Both open", closed: "Both closed" };

/** One entry for each value of a setting. */
function choiceOf<Name extends "theme" | "start">(name: Name, labels: Record<Settings[Name], string>, settings: Settings) {
  return Object.entries<string>(labels).map(([value, label]) => ({
    label,
    isOn: settings[name] === value,
    isOneOf: true,
    onChoose: () => changeSettings({ [name]: value }),
  }));
}

/** How the arrows of the whole drawing are. The one of always leaves nothing in the file. */
function linesGroup({ session, diagram, isStopped }: MenuActions): MenuGroup {
  const { lineShape = "curved" } = diagram;
  return {
    label: "Lines",
    entries: LINE_SHAPES.map((shape) => ({
      label: labelOf(shape),
      isOn: lineShape === shape,
      isOneOf: true,
      isDisabled: isStopped,
      onChoose: () => {
        if (shape !== lineShape) session.edit([saving(THE_DIAGRAM, "lineShape", shape === "curved" ? undefined : shape)]);
      },
    })),
  };
}

export function themeGroups(settings: Settings): MenuGroup[] {
  return [{ label: "Theme", entries: choiceOf("theme", THEMES, settings) }];
}

/** Only what works now. What needs something selected stays in its place, and cannot be chosen without it. */
export function menusOf(does: MenuActions): MenuSpec[] {
  const { session, isStopped, settings, texts, selected, actions, mode, zoom } = does;
  const grid = { label: "Grid", isOn: settings.grid === "on", onChoose: () => changeSettings({ grid: settings.grid === "on" ? "off" : "on" }) };
  const tool = (label: string, name: MouseMode) => ({
    label,
    isOn: mode === name,
    isDisabled: isStopped,
    onChoose: () => does.onMode(mode === name ? "select" : name),
  });
  return [
    {
      name: "File",
      groups: [
        {
          entries: [
            { label: "Diagram details", onChoose: does.onDetails },
            { label: "Rename the diagram", isDisabled: isStopped, onChoose: does.onNaming },
          ],
        },
        {
          entries: [
            { label: "Import a project", onChoose: does.onImport },
            { label: "Export files", onChoose: () => void session.exportFiles() },
          ],
        },
        {
          label: "Copy the text of",
          // The whole diagram first, because there can be many systems.
          entries: [...texts]
            .sort((a, b) => Number(a.isOfSystem) - Number(b.isOfSystem))
            .map((text) => ({ label: text.name, onChoose: () => does.onCopy(text) })),
        },
      ],
    },
    {
      name: "Edit",
      groups: [
        {
          entries: [
            { label: "Undo", keys: "Mod+Z", isDisabled: isStopped, onChoose: () => void session.undo() },
            { label: "Redo", keys: "Mod+Shift+Z", isDisabled: isStopped, onChoose: () => void session.redo() },
          ],
        },
        {
          entries: [
            {
              label: selected === "shape" ? "Edit text" : "Rename",
              keys: "F2",
              isDisabled: !actions?.rename,
              onChoose: () => actions?.rename?.(),
            },
            {
              label: actions?.isClosed ? "Expand" : "Collapse",
              keys: "Space",
              isDisabled: !actions?.toggle,
              onChoose: () => actions?.toggle?.(),
            },
            { label: "Remove", keys: "Del", isDisabled: !actions, onChoose: () => actions?.remove() },
          ],
        },
        { entries: [tool("Link two boxes", "link"), tool("Repeat a style on other boxes", "paint")] },
      ],
    },
    {
      name: "View",
      groups: [
        {
          entries: [
            { label: "Shapes panel", isOn: does.hasPalette, onChoose: () => does.onPalette(!does.hasPalette) },
            { label: "Fields panel", isOn: does.hasPanel, onChoose: () => does.onPanel(!does.hasPanel) },
            {
              label: "Open decisions",
              isOn: does.hasDecisions === true,
              isDisabled: does.hasDecisions === undefined,
              onChoose: () => does.onDecisions(!does.hasDecisions),
            },
          ],
        },
        {
          entries: [
            { label: "Zoom in", isDisabled: !zoom.canGoIn, onChoose: zoom.in },
            { label: "Zoom out", isDisabled: !zoom.canGoOut, onChoose: zoom.out },
            { label: "Real size", onChoose: zoom.reset },
            { label: "Fit the drawing", onChoose: zoom.fit },
          ],
        },
        {
          entries: [
            {
              label: "Arrange",
              isDisabled: isStopped || does.diagram.elements.length + (does.diagram.shapes?.length ?? 0) === 0,
              onChoose: () => {
                session.edit({ act: "arrange" });
                afterFrame(zoom.fit);
              },
            },
          ],
        },
        linesGroup(does),
        { entries: [grid] },
      ],
    },
    {
      name: "Settings",
      groups: [
        ...themeGroups(settings),
        { label: "Drawing", entries: [grid] },
        { label: "Panels, when the page opens", entries: choiceOf("start", STARTS, settings) },
      ],
    },
    {
      name: "Help",
      groups: [
        {
          entries: [
            { label: "How to begin", onChoose: () => does.onHelp("begin") },
            { label: "Shortcuts", onChoose: () => does.onHelp("shortcuts") },
          ],
        },
      ],
    },
  ];
}
