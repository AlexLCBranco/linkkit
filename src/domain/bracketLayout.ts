import { matchGrid, matchOf, nextMatch, roundTitles, slotFeed, type Slot } from "./bracket";
import type { Box } from "./geometry";
import type { Bounds, LayoutOptions, MapLayout } from "./layout";
import type { LinkMap, NodeId, Point, Size } from "./types";

/**
 * A bracket's Tidy up (owner's spec): round 1 is the left column and the
 * final the right one; each match sits halfway between the two matches
 * that feed it. Always left to right, whatever the map's direction.
 *
 * Across the arrows (down the page) the first round's matches stack
 * `columnGap` apart, each one slot as tall as the tallest match, so every
 * later round lands exactly between its feeders and nothing can overlap.
 * A filled-in bracket's rounds needn't halve: see `matchRows`.
 * Along the arrows each round is a column as wide as its widest match,
 * `rowGap` (the arrow length) after the one before, as in every map.
 *
 * `room` keeps space round the matches for what the page draws beside
 * them (the round headings above, the Champion box right of the final),
 * so a tidied bracket never pushes them off the page.
 */

/** Space the bracket's extras take: above the top match, right of the
    final. `left` is added left of round 1 (negative: less than the page
    margin). */
export interface BracketRoom {
  readonly above: number;
  readonly left?: number;
  readonly right: number;
}

/**
 * How far down each match of `grid` sits, `slot` apart. A match nobody in
 * `grid` sends a winner to takes the next free row; one with two such
 * matches sits halfway between them, one with only one (a team starts in
 * the other slot, or a loser comes in) level with it. So every match and
 * all that leads to it by winners keep a band of rows to themselves, and
 * no two matches of a round can meet. Matches whose winner goes nowhere
 * (the final; a match for third place) come one under the other.
 */
export function matchRows(map: LinkMap, grid: readonly NodeId[][], slot: number): Map<NodeId, number> {
  const all = matchGrid(map);
  const inside = new Set(grid.flat());
  const rows = new Map<NodeId, number>();
  let free = slot / 2;
  const place = (id: NodeId): number => {
    const before: number[] = [];
    for (const s of [0, 1] as Slot[]) {
      const feed = slotFeed(map, id, s, all);
      if (feed?.from === "winner" && inside.has(feed.match)) before.push(place(feed.match));
    }
    let y = free;
    if (before.length > 0) y = before.reduce((a, b) => a + b, 0) / before.length;
    else free += slot;
    rows.set(id, y);
    return y;
  };
  for (const id of [...grid].reverse().flat()) if (!rows.has(id) && !nextMatch(map, id)) place(id);
  return rows;
}

export function layoutBracket(
  map: LinkMap,
  sizes: ReadonlyMap<NodeId, Size>,
  options: LayoutOptions,
  room: BracketRoom = { above: 0, right: 0 },
): MapLayout {
  const { columnGap, rowGap, fallbackSize } = options;
  const sizeOf = (id: NodeId) => sizes.get(id) ?? fallbackSize;
  // The rounds still shown: with the first ones hidden (`shownMap`), the
  // first round shown takes round 1's place, stacked from the top.
  const grid = matchGrid(map).filter((column) => column);
  const positions = new Map<NodeId, Point>();
  if (grid.length === 0) return { positions, bounds: { left: 0, top: 0, right: 0, bottom: 0 }, loopLinks: new Set() };

  const slot = Math.max(...grid.flat().map((id) => sizeOf(id).height)) + columnGap;
  const rows = matchRows(map, grid, slot);
  let left = 0;
  for (const column of grid) {
    const width = Math.max(...column.map((id) => sizeOf(id).width));
    const x = left + width / 2;
    for (const id of column) positions.set(id, { x, y: rows.get(id)! });
    left += width + rowGap;
  }
  const right = left - rowGap;
  const top = columnGap / 2;
  const bottom = Math.max(...rows.values()) + slot / 2 - columnGap / 2;
  const bounds: Bounds = { left: 0 - (room.left ?? 0), top: top - room.above, right: right + room.right, bottom };
  return { positions, bounds, loopLinks: new Set() };
}

/** A round's heading: its name, centred over its column, its bottom edge at `bottom`. */
export interface RoundHeading {
  readonly round: number;
  readonly text: string;
  readonly x: number;
  readonly bottom: number;
}

/** Where the page draws the bracket's extras, from where its matches are now. */
export interface BracketDecor {
  readonly headings: readonly RoundHeading[];
  /** The Champion box: its left edge and its middle, level with the final. */
  readonly champion: { readonly left: number; readonly y: number } | null;
}

/**
 * The round headings and the Champion box, placed from the matches as
 * they are drawn (so they glide with them): every heading sits `gap` above
 * the highest match, centred on its column; the Champion box `gap` right of
 * the final, level with it. Boxes not measured yet are left out. With the
 * later rounds pinned (`pinnedRounds`), their headings stay fixed at the
 * top of the screen instead: their bottom edge at `pinned.headingBottom`.
 */
export function bracketDecor(
  map: LinkMap,
  boxes: ReadonlyMap<NodeId, Box>,
  gap: number,
  pinned: { readonly from: number; readonly headingBottom: number } | null = null,
): BracketDecor {
  const grid = matchGrid(map);
  const names = roundTitles(map);
  const placed = grid.flat().map((id) => boxes.get(id)).filter((b): b is Box => !!b);
  if (placed.length === 0) return { headings: [], champion: null };
  const topOf = (columns: readonly NodeId[][]) => {
    const tops = columns.flat().flatMap((id) => {
      const b = boxes.get(id);
      return b ? [b.center.y - b.size.height / 2] : [];
    });
    return tops.length > 0 ? Math.min(...tops) : null;
  };
  const split = pinned && pinned.from > 1 ? pinned.from - 1 : grid.length;
  const top = topOf(grid.slice(0, split)) ?? 0;
  const headings: RoundHeading[] = [];
  for (const [r, column] of grid.entries()) {
    const box = column.map((id) => boxes.get(id)).find((b) => !!b);
    const bottom = pinned && r >= split ? pinned.headingBottom : top - gap;
    if (box) headings.push({ round: r + 1, text: names[r], x: box.center.x, bottom });
  }
  const finalId = grid[grid.length - 1]?.[0];
  const final = finalId && matchOf(map, finalId) ? boxes.get(finalId) : undefined;
  const champion = final ? { left: final.center.x + final.size.width / 2 + gap, y: final.center.y } : null;
  return { headings, champion };
}

/**
 * Pinned later rounds (owner's request, 2026-10-17, as on bracket.tennis):
 * from round `from` on, the matches are drawn packed together and stay
 * fixed in the middle of the screen while the page scrolls; only the early
 * rounds move, and the arrows from the last scrolling round stretch to
 * reach the pinned ones wherever they are.
 *
 * Returns the height (`y`, in page units) each pinned match is drawn at;
 * its across-the-page place stays its own. The first pinned round stacks
 * one slot (the tallest match plus `columnGap`) apart, each later round
 * halfway between its feeders, as Tidy up does. The block is centred in
 * the screen (`view`, in page units) below `above` (room for the fixed
 * headings); taller than that, it starts right under the headings.
 * Nothing is pinned when `from` is not a round after the first one shown.
 * A drawing only: the saved places never change.
 */
export function pinnedRounds(
  map: LinkMap,
  sizes: ReadonlyMap<NodeId, Size>,
  fallback: Size,
  from: number,
  view: { readonly top: number; readonly height: number },
  above: number,
  columnGap: number,
): Map<NodeId, number> {
  const out = new Map<NodeId, number>();
  const grid = matchGrid(map);
  const first = grid.findIndex((column) => column);
  const p = from - 1;
  if (first < 0 || p <= first || !grid[p]) return out;
  const sizeOf = (id: NodeId) => sizes.get(id) ?? fallback;
  const pinned = grid.slice(p);
  const slot = Math.max(...pinned.flat().map((id) => sizeOf(id).height)) + columnGap;
  // Packed, as if the block's top edge were at 0.
  const packed = matchRows(map, pinned, slot);
  // The matches' own height: the slots less the half gaps at both ends.
  const height = Math.max(...packed.values()) + slot / 2 - columnGap;
  const blockTop = view.top + above + Math.max(0, (view.height - above - height) / 2) - columnGap / 2;
  for (const [id, y] of packed) out.set(id, blockTop + y);
  return out;
}
