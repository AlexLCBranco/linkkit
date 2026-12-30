import { arrowRoutes, type ArrowRoute, type RouteOptions } from "./arrows";
import { hasOwnFeeds, isLoserLink, matchOf } from "./bracket";
import type { Box } from "./geometry";
import type { Link, LinkId, LinkMap, NodeId, Point, Size } from "./types";

/**
 * How a map's arrows are drawn: `arrowRoutes`, except in a filled-in
 * bracket with right-angled lines, whose lines also have to pass rounds
 * (a loser sent on to a far row, a winner who skips a round) without
 * running over a match. What the canvas and the image export both call.
 */
export function mapRoutes(
  map: LinkMap,
  links: readonly Link[],
  boxes: ReadonlyMap<NodeId, Box>,
  options: RouteOptions,
  labelSizes: ReadonlyMap<LinkId, Size> = new Map(),
): Map<LinkId, ArrowRoute> {
  if (map.kind === "bracket" && map.arrowStyle === "elbow" && hasOwnFeeds(map)) return bracketRoutes(map, links, boxes, options);
  return arrowRoutes(links, boxes, map.arrowStyle, map.direction, options, labelSizes);
}

/** Where, across the gap between two rounds, the lines turn: the winners'
    all at one place, the losers' spread over a stretch before it, so no two
    kinds ever run along each other. */
const WINNER_TURN = 0.7;
const LOSER_TURNS = { from: 0.1, to: 0.6 };

/** How far a line passing a round keeps from its matches. */
const CLEAR = 8;

/**
 * Every line leaves a match's right side and only goes up or down in the
 * gaps between rounds, where there are no matches. A winner's leaves from
 * the middle, a loser's lower down, and comes in at the row it fills. To
 * pass a round in between, a line runs level at the height nearest its way
 * that touches none of that round's matches (its own height, when free).
 */
function bracketRoutes(map: LinkMap, links: readonly Link[], boxes: ReadonlyMap<NodeId, Box>, options: RouteOptions): Map<LinkId, ArrowRoute> {
  const out = new Map<LinkId, ArrowRoute>();
  const roundOf = (id: NodeId) => matchOf(map, id)?.round ?? 0;
  const columns = new Map<number, { left: number; right: number; boxes: Box[] }>();
  for (const [id, box] of boxes) {
    const [left, right] = [box.center.x - box.size.width / 2, box.center.x + box.size.width / 2];
    const column = columns.get(roundOf(id)) ?? { left, right, boxes: [] };
    columns.set(roundOf(id), {
      left: Math.min(column.left, left),
      right: Math.max(column.right, right),
      boxes: [...column.boxes, box],
    });
  }
  const rounds = [...columns.keys()].sort((a, b) => a - b);

  const drawn = links.filter((l) => boxes.has(l.from) && boxes.has(l.to));
  const losers = drawn.filter((l) => isLoserLink(map, l));
  // Each line's height where it comes in. Two winners into one match come
  // in side by side, as their matches sit, as in every bracket.
  const entry = new Map<LinkId, number>();
  for (const l of drawn) {
    const to = boxes.get(l.to)!;
    if (losers.includes(l)) {
      const slot = matchOf(map, l.to)!.feeds!.findIndex((f) => f.from === "loser" && f.match === l.from);
      entry.set(l.id, to.center.y + (slot === 0 ? -1 : 1) * (to.size.height / 4));
      continue;
    }
    const other = drawn.find((o) => o !== l && o.to === l.to && !losers.includes(o));
    const side = other ? Math.sign(boxes.get(l.from)!.center.y - boxes.get(other.from)!.center.y) : 0;
    entry.set(l.id, to.center.y + (side * options.elbow.entrySpread) / 2);
  }

  for (const l of drawn) {
    const [from, to] = [boxes.get(l.from)!, boxes.get(l.to)!];
    const isLoser = losers.includes(l);
    const first = rounds.indexOf(roundOf(l.from));
    const last = rounds.indexOf(roundOf(l.to));
    if (first >= last) continue;
    // Losers going into one round each turn at a place of their own.
    const beside = losers.filter((o) => roundOf(o.to) === roundOf(l.to));
    const share = isLoser
      ? LOSER_TURNS.from + ((beside.indexOf(l) + 1) / (beside.length + 1)) * (LOSER_TURNS.to - LOSER_TURNS.from)
      : WINNER_TURN;
    /** Where this line turns in the gap after `rounds[i]`. */
    const turnAfter = (i: number) => {
      const left = columns.get(rounds[i])!.right;
      return left + (columns.get(rounds[i + 1])!.left - left) * share;
    };

    const start: Point = { x: from.center.x + from.size.width / 2, y: from.center.y + (isLoser ? from.size.height / 4 : 0) };
    const end: Point = { x: to.center.x - to.size.width / 2, y: entry.get(l.id)! };
    const passed = rounds.slice(first + 1, last).flatMap((r) => columns.get(r)!.boxes);
    const level = passed.length > 0 ? levelPast(passed, start.y, end.y) : start.y;
    const [x1, x2] = [turnAfter(first), turnAfter(last - 1)];
    const points = withoutBends([start, { x: x1, y: start.y }, { x: x1, y: level }, { x: x2, y: level }, { x: x2, y: end.y }, end]);
    out.set(l.id, { points, corner: options.elbow.corner, head: null, tip: end, labelFrom: points[points.length - 2], labelTo: end });
  }
  return out;
}

/** The height that touches none of the `passed` matches with the least way
    up and down between `from` and `to`; `from` itself wins a tie. */
function levelPast(passed: readonly Box[], from: number, to: number): number {
  const reach = (b: Box) => b.size.height / 2 + CLEAR;
  const free = (y: number) => passed.every((b) => Math.abs(b.center.y - y) >= reach(b));
  const way = (y: number) => Math.abs(y - from) + Math.abs(y - to);
  const levels = [from, to, ...passed.flatMap((b) => [b.center.y - reach(b), b.center.y + reach(b)])].filter(free);
  // The highest match's top edge is always free, so there is one.
  return levels.reduce((best, y) => (way(y) < way(best) - 0.5 ? y : best));
}

/** `points` without the ones that change nothing (a turn of no height, or
    a stop on a straight line). */
function withoutBends(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    const before = out[out.length - 2];
    if (before && ((Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - p.y) < 0.01) || (Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - p.x) < 0.01))) out.pop();
    out.push(p);
  }
  return out;
}
