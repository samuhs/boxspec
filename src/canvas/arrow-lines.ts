import { endId, isContract, isShape, isSystem, lineShapeOf, resolveFlows, type Diagram, type FlowEnd } from "../core/index.js";
import { between, middleOf, overlaps, type Box, type Point } from "./box.js";
import { spread, type Spread } from "./elbow-lanes.js";
import { edgeOf, ElbowSearch, isSideways, type Around, type Track } from "./elbow-search.js";
import type { Port } from "./generic-shape.js";
import { lineEnd, type LineEnd } from "./line-ends.js";
import { ENDS, shownEnd, shownRelations, touchOf, type Places } from "./placement.js";

/** An arrow with straight stretches: where it touches each box, and its corners between them. */
export interface ArrowLine {
  from: Port;
  to: Port;
  points: Point[];
}

/** An arrow that is not a curve, before it has a way. */
interface Link {
  id: string;
  from: End;
  to: End;
}

/** Where a line can touch one end of its arrow. */
interface End {
  id: string;
  ends: LineEnd[];
  isShape: boolean;
}

/** To not arrive where another one leaves a shape, or the other way round, which would read as one line. */
const COST_OF_SHARED = 160;
/** What is written below a box in a project. */
const TAG_HEIGHT = 24;

/** What the lines of a drawing go around, and what they are. */
interface Scene {
  links: Link[];
  /** By the id of each box, with what is written below it. */
  obstacles: Map<string, Box>;
  /** What the names and the borders of the projects take. */
  frames: Box[];
  tracks: Map<string, Track>;
}

/** What is written in the drawing outside its boxes. */
export interface Written {
  /** The boxes with the name of a project below them. */
  tagged: ReadonlySet<string>;
  /** Where the names of the frames are. */
  names: Box[];
}

const known = new WeakMap<Places, Scene & { lines: Map<string, ArrowLine> }>();

/**
 * Every arrow that is not a curve, by its id. Those that stay inside a system are not here: they run beside its items.
 * `rest` is the same drawing without a box in the hand: while that moves, only the lines that it touches look for
 * another way.
 */
export function linesOf(diagram: Diagram, places: Places, { tagged, names }: Written, rest?: Written & { places: Places }): Map<string, ArrowLine> {
  const before = known.get(places);
  if (before) return before.lines;
  const isMoving = rest !== undefined && rest.places !== places;
  if (isMoving) linesOf(diagram, rest.places, rest);
  const obstacles = obstaclesOf(places, tagged);
  const scene: Scene = { links: linksOf(diagram, places, "elbow", obstacles), obstacles, frames: [...names, ...bordersOf(places)], tracks: new Map() };
  const { points } = scene.links.length === 0 ? { points: [] } : isMoving ? follow(scene, known.get(rest.places)!) : settle(scene);
  const lines = new Map([
    ...straightLines(linksOf(diagram, places, "straight", obstaclesOf(places, new Set()))),
    ...[...scene.tracks].map(([id, { from, to }], index) => [id, lineOf(from, to, points[index]!)] as const),
  ]);
  known.set(places, { ...scene, lines });
  return lines;
}

function lineOf(from: LineEnd, to: LineEnd, points: Point[]): ArrowLine {
  return { from: { side: from.side, ...points[0]! }, to: { side: to.side, ...points.at(-1)! }, points };
}

function obstaclesOf({ elements, shapes }: Places, tagged: ReadonlySet<string>): Map<string, Box> {
  return new Map(
    [...elements, ...shapes].map(([id, { x, y, width, height }]) => [id, { x, y, width, height: height + (tagged.has(id) ? TAG_HEIGHT : 0) }]),
  );
}

function linksOf(diagram: Diagram, places: Places, shape: "elbow" | "straight", obstacles: Map<string, Box>): Link[] {
  const isWanted = (id: string) => lineShapeOf(diagram, id) === shape;
  const shift = shape === "elbow" ? ENDS : { leave: 0, arrive: 0 };
  const endOf = (end: FlowEnd, way: keyof typeof ENDS): End => {
    if (isShape(end)) {
      const box = places.shapes.get(end.id)!;
      const { x, y } = middleOf(box);
      const sides = (["bottom", "right", "left", "top"] as const).map((side) =>
        lineEnd(side, box, obstacles.get(end.id)!, end.shape, side === "left" || side === "right" ? y : x),
      );
      return { id: end.id, ends: sides, isShape: true };
    }
    const holder = places.elements.get(end.element.id)!;
    const { middle, ...touch } = touchOf(end, holder);
    const touched = { ...touch, x: holder.x + touch.x, y: holder.y + touch.y };
    const outline = end.element.type === "decisionCriterion" ? "diamond" : "rectangle";
    const obstacle = obstacles.get(end.element.id)!;
    const across = (side: "left" | "right") => lineEnd(side, touched, obstacle, outline, touched.y + middle, shift[way]);
    const down = (side: "top" | "bottom") => lineEnd(side, touched, obstacle, outline, touched.x + touched.width / 2, shift[way]);
    // An item is beside others, so only its left and its right are free.
    const isItem = isSystem(end.element) && end.item !== undefined;
    return { id: endId(end), ends: isItem ? [across("right"), across("left")] : [across("right"), across("left"), down("top"), down("bottom")], isShape: false };
  };
  const linkOf = (id: string, from: FlowEnd, to: FlowEnd): Link => ({ id, from: endOf(from, "leave"), to: endOf(to, "arrive") });
  return [
    ...shownRelations(diagram)
      .filter((relation) => isContract(relation) && isWanted(relation.details.id))
      .map(({ details, from, to }) => linkOf(details.id, from, to)),
    ...resolveFlows(diagram)
      // One that goes back to its own shape cannot be straight, and stays a curve.
      .filter(({ details: { id, from, to } }) => isWanted(id) && (shape === "elbow" || from !== to))
      .map(({ details, from, to }) => linkOf(details.id, shownEnd(diagram, from), shownEnd(diagram, to))),
  ];
}

/** How many times the lines that do not fit in a passage look for another one. */
const TRIES = 4;

/** The best way for each arrow. Where a passage has more lines than it can hold, the last ones of the file go around. */
function settle(scene: Scene): Spread {
  const { links, tracks } = scene;
  const around = aroundOf(scene);
  const search = new ElbowSearch(around, endsOf(links));
  findTracks(scene, search, () => undefined);
  let now = spread([...tracks.values()], around);
  let best = { ...now, tracks: new Map(tracks) };
  for (let tries = 0; tries < TRIES && now.crowds.length > 0; tries++) {
    const before = new Map(tracks);
    const leaving = new Set<Track>();
    for (const crowd of now.crowds) {
      const all = [...before.values()].filter((track) => crowd.has(track));
      for (const track of all) search.crowd(track);
      for (const track of all.slice(Math.ceil(all.length / 2))) leaving.add(track);
    }
    findTracks(scene, search, (id) => (leaving.has(before.get(id)!) ? undefined : before.get(id)));
    now = spread([...tracks.values()], around);
    if (sizeOf(now) < sizeOf(best)) best = { ...now, tracks: new Map(tracks) };
  }
  for (const [id, track] of best.tracks) tracks.set(id, track);
  return best;
}

const sizeOf = ({ crowds }: Spread) => crowds.reduce((sum, crowd) => sum + crowd.size, 0);

/** While something moves, only the lines that it touches look for a way. The others stay as in `rest`. */
function follow(scene: Scene, rest: Scene): Spread {
  const { links, obstacles, tracks } = scene;
  const around = aroundOf(scene);
  const moved = [...obstacles].flatMap(([id, box]) => (isSamePlace(box, rest.obstacles.get(id)!) ? [] : [box]));
  const byId = new Map(links.map((link) => [link.id, link]));
  const search = new ElbowSearch(around, endsOf(links));
  findTracks(scene, search, (id) => keptTrack(rest.tracks.get(id)!, byId.get(id)!, moved));
  return spread([...tracks.values()], around);
}

function endsOf(links: Link[]): LineEnd[] {
  return links.flatMap(({ from, to }) => [...from.ends, ...to.ends]);
}

/** `kept` gives the way that an arrow has already, if it can stay there. */
function findTracks({ links, tracks }: Scene, search: ElbowSearch, kept: (id: string) => Track | undefined): void {
  const used = { leave: new Map<string, Set<Port["side"]>>(), arrive: new Map<string, Set<Port["side"]>>() };
  const priced = ({ id, ends, isShape }: End, way: keyof typeof used): LineEnd[] => {
    const taken = isShape ? used[way === "leave" ? "arrive" : "leave"].get(id) : undefined;
    return taken ? ends.map((end) => (taken.has(end.side) ? { ...end, cost: end.cost + COST_OF_SHARED } : end)) : ends;
  };
  for (const { id, from, to } of links) {
    const track = kept(id) ?? search.find(priced(from, "leave"), priced(to, "arrive"));
    tracks.set(id, track);
    used.leave.set(from.id, (used.leave.get(from.id) ?? new Set()).add(track.from.side));
    used.arrive.set(to.id, (used.arrive.get(to.id) ?? new Set()).add(track.to.side));
  }
}

function aroundOf({ obstacles, frames }: Scene): Around {
  return { boxes: [...obstacles.values()], frames };
}

function bordersOf({ frames }: Places): Box[] {
  return [...frames.values()].flatMap(({ x, y, width, height }) => [
    { x, y, width, height: 1 },
    { x, y: y + height, width, height: 1 },
    { x, y, width: 1, height },
    { x: x + width, y, width: 1, height },
  ]);
}

function isSamePlace(one: Box, other: Box): boolean {
  return one.x === other.x && one.y === other.y && one.width === other.width && one.height === other.height;
}

/** The same way as before, if both ends are where they were, or went together, and nothing that moved is on it. */
function keptTrack({ from, to, points }: Track, link: Link, moved: Box[]): Track | undefined {
  const start = link.from.ends.find(({ side }) => side === from.side)!;
  const end = link.to.ends.find(({ side }) => side === to.side)!;
  const [right, down] = [start.box.x - from.box.x, start.box.y - from.box.y];
  if (end.box.x - to.box.x !== right || end.box.y - to.box.y !== down) return undefined;
  const now = points.map(({ x, y }) => ({ x: x + right, y: y + down }));
  const isBlocked = moved.some((box) => {
    const near = { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 };
    return box !== start.box && box !== end.box && now.some((point, index) => index > 0 && overlaps(near, between(now[index - 1]!, point)));
  });
  return isBlocked ? undefined : { from: start, to: end, points: now };
}

/** How far aside a straight line goes to not be on top of another one, in the order in which it tries. */
const ASIDE = [0, 14, -14, 28, -28];
/** Closer than this all along, two straight lines look like one. */
const APART = 8;

/** From side to side of the two boxes, whatever is between them. */
function straightLines(links: Link[]): [string, ArrowLine][] {
  const drawn: [Point, Point][] = [];
  return links.map((link) => {
    const [from, to] = closest(link);
    const [start, end] = [from.touch(from.at), to.touch(to.at)];
    const isRising = (end.x - start.x) * (end.y - start.y) < 0;
    const places = ASIDE.map((aside): [Point, Point] => {
      const shifted = (one: LineEnd) => {
        // Both ends to the same side of the line, so that it stays beside the other one.
        const by = isSideways(one) || isRising ? aside : -aside;
        return one.touch(Math.min(one.max, Math.max(one.min, one.at + by)));
      };
      return [shifted(from), shifted(to)];
    });
    const place = places.find((line) => !drawn.some((other) => isOnTop(line, other))) ?? places[0]!;
    drawn.push(place);
    return [link.id, lineOf(from, to, place)];
  });
}

/** Whether two lines are together where they are side by side. */
function isOnTop([start, end]: [Point, Point], other: [Point, Point]): boolean {
  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  const [right, down] = [(end.x - start.x) / length, (end.y - start.y) / length];
  // How far each end of the other one is along this one, and how far aside.
  const [one, two] = other
    .map(({ x, y }) => ({ along: (x - start.x) * right + (y - start.y) * down, aside: (y - start.y) * right - (x - start.x) * down }))
    .sort((a, b) => a.along - b.along) as [{ along: number; aside: number }, { along: number; aside: number }];
  const [from, to] = [Math.max(0, one.along), Math.min(length, two.along)];
  if (to - from < APART) return false;
  const asideAt = (along: number) => one.aside + ((along - one.along) / (two.along - one.along)) * (two.aside - one.aside);
  return Math.abs(asideAt(from)) < APART && Math.abs(asideAt(to)) < APART;
}

/** The two sides with the shortest line between them that does not go through one of its own boxes. */
function closest({ from, to }: Link): [LineEnd, LineEnd] {
  let best: { cost: number; ends: [LineEnd, LineEnd] } | undefined;
  for (const start of from.ends) {
    for (const end of to.ends) {
      const [one, other] = [start.touch(start.at), end.touch(end.at)];
      const isOut = leaves(start, one, other) && leaves(end, other, one);
      const cost = Math.hypot(one.x - other.x, one.y - other.y) + (isOut ? 0 : 1e6);
      if (!best || cost < best.cost - 0.01) best = { cost, ends: [start, end] };
    }
  }
  return best!.ends;
}

/** Whether a line from one end to a point goes away from its box. */
function leaves(end: LineEnd, from: Point, to: Point): boolean {
  const edge = edgeOf(end);
  switch (end.side) {
    case "left":
      return to.x < Math.min(edge, from.x);
    case "right":
      return to.x > Math.max(edge, from.x);
    case "top":
      return to.y < Math.min(edge, from.y);
    case "bottom":
      return to.y > Math.max(edge, from.y);
  }
}
