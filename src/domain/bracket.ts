import { createLinkId, createNodeId, createPlayerId } from "./ids";
import { cleanName, createMap } from "./map";
import type { Link, LinkId, LinkMap, MapId, MapNode, Match, NodeId, Player, PlayerId, Size, SlotFeed } from "./types";

/**
 * Bracket mode: a single-elimination tournament, on the same boxes and
 * arrows as every map (owner's spec, `reference/bracket-spec.md`). The
 * rules live in rules.ts (`bracket`: the structure is fixed); this file
 * holds what only a bracket needs, all pure:
 *
 *  - `createBracket`: every match of a 4- to 256-player bracket at once;
 *  - `renamePlayer` / `pasteNames`: typing the first round's names;
 *  - `pickWinner` / `setWinner`: a result, moving the winner on, and
 *    clearing every later result that stood on the old one;
 *  - `repairBracket`: a saved bracket put back in order on load.
 *
 * Each match is a box (`MapNode.match`); each player is stored once
 * (`LinkMap.players`) and slots hold player ids, never names, so a rename
 * shows everywhere the player has reached. Match `index` of round `r`
 * feeds match `index >> 1` of round `r + 1`, into slot `index & 1`; the
 * arrows (match -> the match it feeds) only draw that.
 *
 * A filled-in bracket (`filledBracket.ts`: a play-in, teams that start in a
 * later round) says so itself instead: each of its matches holds who comes
 * into its two slots (`Match.feeds`), the winner or the loser of any
 * earlier match, or a team. `slotFeed` and `outlets` answer for both, and
 * everything else here goes through them.
 */

export const BRACKET_SIZES = [4, 8, 16, 32, 64, 128, 256] as const;
export type BracketSize = (typeof BRACKET_SIZES)[number];

/** Top or bottom row of a match. */
export type Slot = 0 | 1;

export interface BracketIds {
  readonly node: () => NodeId;
  readonly link: () => LinkId;
  readonly player: () => PlayerId;
}

const NEW_IDS: BracketIds = { node: createNodeId, link: createLinkId, player: createPlayerId };

/** How many rounds a bracket of `size` players has (4 -> 2, 64 -> 6). */
export const roundsFor = (size: number): number => Math.round(Math.log2(size));

/**
 * The column headings, first round first: "Round 1", "Round 2" …, with the
 * last five called "Round of 32", "Round of 16", "Quarterfinals",
 * "Semifinals" and "Final" (only the ones that exist).
 */
export function roundNames(size: number): string[] {
  const rounds = roundsFor(size);
  const last = ["Final", "Semifinals", "Quarterfinals", "Round of 16", "Round of 32"];
  return Array.from({ length: rounds }, (_, i) => last[rounds - 1 - i] ?? `Round ${i + 1}`);
}

export const matchOf = (map: LinkMap, id: NodeId): Match | undefined => map.nodes[id]?.match;

/** Every match, by round and place: `grid[round - 1][index]`. */
export function matchGrid(map: LinkMap): NodeId[][] {
  const grid: NodeId[][] = [];
  for (const node of Object.values(map.nodes)) {
    if (!node.match) continue;
    (grid[node.match.round - 1] ??= [])[node.match.index] = node.id;
  }
  return grid;
}

/** How many players the bracket is for. */
export const bracketSize = (map: LinkMap): number => (matchGrid(map)[0]?.length ?? 0) * 2;

/** Each round's name, first round first: the ones a filled-in bracket was
    given, else the usual ones. In a bracket whose rounds don't halve, only
    the rounds that do up to the final get "Semifinals" and the like. */
export function roundTitles(map: LinkMap): string[] {
  const grid = matchGrid(map);
  const usual = roundNames(2 ** grid.length);
  return Array.from(grid, (column, r) => {
    const given = map.roundNames?.[r];
    if (given) return given;
    return !column || column.length === 2 ** (grid.length - 1 - r) ? usual[r] : `Round ${r + 1}`;
  });
}

/** Whether this is a filled-in bracket: its matches say themselves who
    comes into them (`Match.feeds`). */
export const hasOwnFeeds = (map: LinkMap): boolean => Object.values(map.nodes).some((n) => n.match?.feeds);

const TEAM: SlotFeed = { from: "team" };

/** Who comes into slot `slot` of match `id`; `null` when the match that
    decides it isn't on the map (its round is hidden). `grid`: the map's
    `matchGrid`, when the caller has it. */
export function slotFeed(map: LinkMap, id: NodeId, slot: Slot, grid?: NodeId[][]): SlotFeed | null {
  const match = matchOf(map, id);
  if (!match) return null;
  if (match.feeds) {
    const feed = match.feeds[slot];
    return feed.from === "team" || matchOf(map, feed.match) ? feed : null;
  }
  if (match.round === 1) return TEAM;
  const feeder = (grid ?? matchGrid(map))[match.round - 2]?.[match.index * 2 + slot];
  return feeder ? { from: "winner", match: feeder } : null;
}

/** Whether a team starts in this slot, so its name is typed there. */
export const teamStarts = (match: Match, slot: Slot): boolean =>
  match.feeds ? match.feeds[slot].from === "team" : match.round === 1;

/** One place a match sends a player to: slot `slot` of match `id`. */
export interface Outlet {
  readonly id: NodeId;
  readonly slot: Slot;
  readonly takes: "winner" | "loser";
}

/** Every place match `id` sends a player to: its winner, and in a filled-in
    bracket maybe its loser too. None for the final. */
export function outlets(map: LinkMap, id: NodeId): Outlet[] {
  const match = matchOf(map, id);
  if (!match) return [];
  if (!match.feeds) {
    const next = matchGrid(map)[match.round]?.[match.index >> 1];
    return next ? [{ id: next, slot: (match.index & 1) as Slot, takes: "winner" }] : [];
  }
  const out: Outlet[] = [];
  for (const node of Object.values(map.nodes)) {
    node.match?.feeds?.forEach((feed, slot) => {
      if (feed.from !== "team" && feed.match === id) out.push({ id: node.id, slot: slot as Slot, takes: feed.from });
    });
  }
  return out;
}

/** The match the winner of `id` goes on to, and which of its slots, or
    `null` for the final. */
export function nextMatch(map: LinkMap, id: NodeId): { readonly id: NodeId; readonly slot: Slot } | null {
  const next = outlets(map, id).find((o) => o.takes === "winner");
  return next ? { id: next.id, slot: next.slot } : null;
}

/** Who a match sends on: its winner, its loser, or `null` while not played. */
function sentOn(match: Match, takes: "winner" | "loser"): PlayerId | null {
  if (match.winner === null || takes === "winner") return match.winner;
  return match.slots.find((p) => p !== match.winner) ?? null;
}

/** Whether the arrow `link` shows where a match's loser goes. */
export const isLoserLink = (map: LinkMap, link: Pick<Link, "from" | "to">): boolean =>
  !!matchOf(map, link.to)?.feeds?.some((feed) => feed.from === "loser" && feed.match === link.from);

/** The slot of the team that plays at home, or `null`: nobody is marked,
    a team isn't known yet, or neither seed is better. */
export function homeSlot(map: LinkMap, id: NodeId): Slot | null {
  const match = matchOf(map, id);
  if (match?.home !== "better-seed") return null;
  const [top, bottom] = match.slots.map((p) => (p ? map.players?.[p]?.seed : undefined));
  if (top === undefined || bottom === undefined || top === bottom) return null;
  return top < bottom ? 0 : 1;
}

/** What an empty slot waiting for a loser says: "Loser of Ann v Bob".
    `null` for any other slot (it shows a dash). */
export function loserSlotText(map: LinkMap, id: NodeId, slot: Slot): string | null {
  const match = matchOf(map, id);
  const feed = match?.feeds?.[slot];
  if (!match || feed?.from !== "loser" || !isEmptySlot(map, match.slots[slot])) return null;
  const known = matchOf(map, feed.match)?.slots.every((p) => !isEmptySlot(map, p));
  return known ? `Loser of ${matchTitle(map, feed.match)}` : "Loser of an earlier match";
}

/**
 * The earlier matches a selected match lights up: the path its players took
 * to get here, not every match that feeds it (owner's call, 2026-10-16).
 * With a winner, only the winner's path; without one, each player's path,
 * and for a still-empty slot every match that could send a player into it.
 * With a `slot` (the row under the mouse), only that row's player's path,
 * winner or not: the two rows' paths are separate (owner's call, 2026-10-17).
 */
export const pathTo = (map: LinkMap, id: NodeId, slot: Slot | null = null): Set<NodeId> => tracePath(map, id, slot).matches;

/** One arrow's two ends as one text, to look it up in `tracePath`'s `steps`. */
export const stepKey = (from: NodeId, to: NodeId): string => `${from}>${to}`;

/** `pathTo`, with the arrows taken too (`steps`): in a filled-in bracket a
    match has two arrows out, and only the one the player took lights up. */
export function tracePath(map: LinkMap, id: NodeId, slot: Slot | null = null): { matches: Set<NodeId>; steps: Set<string> } {
  const grid = matchGrid(map);
  const matches = new Set<NodeId>();
  const steps = new Set<string>();
  // `player`: the one player to follow back from `at`, or `null` for both
  // slots. `only`: just this slot of `at`.
  const visit = (at: NodeId, player: PlayerId | null, only: Slot | null = null): void => {
    const match = matchOf(map, at);
    if (!match) return;
    match.slots.forEach((p, s) => {
      if (only !== null ? s !== only : player && p !== player) return;
      const feed = slotFeed(map, at, s as Slot, grid);
      if (!feed || feed.from === "team") return;
      matches.add(feed.match);
      steps.add(stepKey(feed.match, at));
      visit(feed.match, p);
    });
  };
  visit(id, slot === null ? (matchOf(map, id)?.winner ?? null) : null, slot);
  return { matches, steps };
}

/** The final's winner, or `null`. */
export function champion(map: LinkMap): PlayerId | null {
  const grid = matchGrid(map);
  const final = grid[grid.length - 1]?.[0];
  return (final && matchOf(map, final)?.winner) ?? null;
}

/** A player's name ("" when not typed yet, or no such player). */
export const playerName = (map: LinkMap, id: PlayerId | null): string => (id && map.players?.[id]?.name) || "";

/** One slot where a team starts, so its name is typed there. */
export interface FirstRoundSlot {
  readonly match: NodeId;
  readonly slot: Slot;
  readonly player: PlayerId;
}

/** The first round's slots top to bottom (in a filled-in bracket, then the
    teams that start in a later round): the order Enter / Tab and a paste
    walk through. */
export function firstRoundSlots(map: LinkMap): FirstRoundSlot[] {
  const out: FirstRoundSlot[] = [];
  for (const id of matchGrid(map).flat()) {
    const match = matchOf(map, id)!;
    match.slots.forEach((player, slot) => {
      if (player && teamStarts(match, slot as Slot)) out.push({ match: id, slot: slot as Slot, player });
    });
  }
  return out;
}

const linkOf = (id: LinkId, from: NodeId, to: NodeId): Link => ({ id, from, to, label: "" });

/** The arrows a bracket's matches call for: each match to every one it
    feeds, its winner's and its loser's. */
export function bracketLinks(map: LinkMap, newLinkId: () => LinkId): Record<LinkId, Link> {
  const kept = new Map<string, LinkId>();
  for (const link of Object.values(map.links)) kept.set(stepKey(link.from, link.to), link.id);
  const links: Record<LinkId, Link> = {};
  for (const node of Object.values(map.nodes)) {
    for (const next of outlets(map, node.id)) {
      const id = kept.get(stepKey(node.id, next.id)) ?? newLinkId();
      links[id] = linkOf(id, node.id, next.id);
    }
  }
  return links;
}

/**
 * A new bracket for `size` players: every match of every round, the
 * first round's slots each holding a player with no name yet. `firstPlayer`
 * is the top slot of the first match, where typing starts.
 */
export function createBracket(
  id: MapId,
  name: string,
  page: Size,
  size: BracketSize,
  ids: BracketIds = NEW_IDS,
): { map: LinkMap; firstPlayer: PlayerId } {
  const nodes: Record<NodeId, MapNode> = {};
  const players: Record<PlayerId, Player> = {};
  const rounds = roundsFor(size);
  for (let round = 1; round <= rounds; round++) {
    for (let index = 0; index < size >> round; index++) {
      const slot = (): PlayerId | null => {
        if (round > 1) return null;
        const player = ids.player();
        players[player] = { id: player, name: "" };
        return player;
      };
      const match: Match = { round, index, slots: [slot(), slot()], winner: null };
      const node = ids.node();
      nodes[node] = { id: node, name: "", x: 0, y: 0, color: null, status: null, match };
    }
  }
  // Left to right, round 1 to the final: the arrows leave each match's right side.
  const blank: LinkMap = { ...createMap(id, name, page, "bracket"), direction: "LR", arrowStyle: "elbow", nodes, players };
  const map = { ...blank, links: bracketLinks(blank, ids.link) };
  return { map, firstPlayer: firstRoundSlots(map)[0].player };
}

/** Renames a player (one line, tidied). Every slot they have reached shows
    the new name, since slots hold the player, not the name. Results stay,
    even when the name is emptied (owner's call, 2026-10-16). */
export function renamePlayer(map: LinkMap, id: PlayerId, name: string): LinkMap {
  const player = map.players?.[id];
  const clean = cleanName(name);
  if (!player || player.name === clean) return map;
  return { ...map, players: { ...map.players, [id]: { ...player, name: clean } } };
}

/**
 * Pastes several lines into the first round, one name per line, starting
 * at `from`'s slot and going down. Blank lines are skipped. `filled` is how
 * many slots got a name; `ignored` how many names were left over past the
 * last slot (for the message).
 */
export function pasteNames(
  map: LinkMap,
  from: PlayerId,
  text: string,
): { map: LinkMap; filled: number; ignored: number } {
  const slots = firstRoundSlots(map);
  const start = slots.findIndex((s) => s.player === from);
  if (start < 0) return { map, filled: 0, ignored: 0 };
  const names = text.split(/\r?\n/).map(cleanName).filter(Boolean);
  const room = slots.slice(start);
  let out = map;
  names.slice(0, room.length).forEach((name, i) => (out = renamePlayer(out, room[i].player, name)));
  const filled = Math.min(names.length, room.length);
  return { map: out, filled, ignored: names.length - filled };
}

/** Whether a slot is empty: no player yet (later rounds), or a first-round
    player with no name. */
export const isEmptySlot = (map: LinkMap, player: PlayerId | null): boolean => !playerName(map, player);

/** Whether a match can have a winner: both its slots are filled. */
export function canPickWinner(map: LinkMap, id: NodeId): boolean {
  const match = matchOf(map, id);
  return !!match && !match.slots.some((p) => isEmptySlot(map, p));
}

/** What a click on a match with an empty slot says. */
export const EMPTY_SLOT_HINT = "Both players are needed before this match has a winner.";

/** A result edit: the new map, and how many later results it cleared. */
export interface ResultEdit {
  readonly map: LinkMap;
  readonly cleared: number;
}

const withMatch = (nodes: Record<NodeId, MapNode>, id: NodeId, change: Partial<Match>): void => {
  const node = nodes[id];
  nodes[id] = { ...node, match: { ...node.match!, ...change } };
};

/**
 * Sets (or with `null` clears) a match's result. The winner moves into the
 * next match's slot (and in a filled-in bracket the loser into its own); if
 * a match it changed had a result, that no longer stands (one of its
 * players changed), so it is cleared, and so on to the final: every later
 * result on the path (owner's call, 2026-10-16), no others. `cleared`
 * counts those later results. The same map when nothing changes; `null`
 * when refused (not one of the match's players, or a slot is empty).
 */
export function setWinner(map: LinkMap, id: NodeId, winner: PlayerId | null): ResultEdit | null {
  const match = matchOf(map, id);
  if (!match) return null;
  if (winner !== null && (!match.slots.includes(winner) || !canPickWinner(map, id))) return null;
  if (match.winner === winner) return { map, cleared: 0 };
  const nodes = { ...map.nodes };
  withMatch(nodes, id, { winner });
  const moved = { ...map, nodes };
  let cleared = 0;
  const changed = [id];
  let at: NodeId | undefined;
  while ((at = changed.pop()) !== undefined) {
    for (const next of outlets(moved, at)) {
      const ahead = nodes[next.id].match!;
      const slots: [PlayerId | null, PlayerId | null] = [...ahead.slots];
      slots[next.slot] = sentOn(nodes[at].match!, next.takes);
      if (slots[next.slot] === ahead.slots[next.slot]) continue;
      withMatch(nodes, next.id, { slots, winner: null });
      if (ahead.winner === null) continue;
      cleared++;
      changed.push(next.id);
    }
  }
  return { map: moved, cleared };
}

export const clearWinner = (map: LinkMap, id: NodeId): ResultEdit | null => setWinner(map, id, null);

/**
 * A click on a player's row: marks them the winner; on the bold winner
 * again, clears the result; on the other player, switches it. `null` when
 * refused (a slot of the match is empty).
 */
export function pickWinner(map: LinkMap, id: NodeId, slot: Slot): ResultEdit | null {
  const match = matchOf(map, id);
  const player = match?.slots[slot];
  if (!match || !player || !canPickWinner(map, id)) return null;
  return setWinner(map, id, match.winner === player ? null : player);
}

/** The short message after a result edit that cleared later results. */
export const clearedText = (cleared: number): string | null =>
  cleared === 0 ? null : `Cleared ${cleared} later ${cleared === 1 ? "result" : "results"}`;

/**
 * After two versions of a bracket were merged result by result: every slot
 * set from the results before it, and a result kept only if one of the
 * `versions` had it between the same two players. A result between players
 * who no longer meet is cleared, as `setWinner` does.
 */
export function settleResults(map: LinkMap, versions: readonly LinkMap[]): LinkMap {
  const grid = matchGrid(map);
  const nodes = { ...map.nodes };
  const settled = { ...map, nodes };
  for (const id of grid.flat()) {
    const match = nodes[id].match!;
    const slots = match.slots.map((p, s) => {
      const feed = slotFeed(settled, id, s as Slot, grid);
      return !feed || feed.from === "team" ? p : sentOn(nodes[feed.match].match!, feed.from);
    }) as [PlayerId | null, PlayerId | null];
    const stands = versions.some((v) => {
      const had = matchOf(v, id);
      return had?.winner === match.winner && had.slots[0] === slots[0] && had.slots[1] === slots[1];
    });
    withMatch(nodes, id, { slots, winner: stands ? match.winner : null });
  }
  return settled;
}

/** Whether a filled-in bracket's matches fit together: no place missing in
    any round, everyone comes from an earlier round, a match sends its
    winner (and its loser) to one place at most and never both to the same
    match, and every winner before the last round goes on. */
export function feedsFit(map: LinkMap): boolean {
  const grid = matchGrid(map);
  const sent = new Set<string>();
  for (let r = 0; r < grid.length; r++) {
    const column = grid[r] ?? [];
    if (column.length === 0) return false;
    for (let i = 0; i < column.length; i++) {
      const feeds = column[i] && matchOf(map, column[i])!.feeds;
      if (!feeds) return false;
      for (const feed of feeds) {
        if (feed.from === "team") continue;
        const feeder = matchOf(map, feed.match);
        const key = `${feed.from}:${feed.match}`;
        if (!feeder || feeder.round > r || sent.has(key)) return false;
        sent.add(key);
      }
      const [a, b] = feeds;
      if (a.from !== "team" && b.from !== "team" && a.match === b.match) return false;
    }
  }
  return grid.slice(0, -1).every((column) => column.every((id) => sent.has(`winner:${id}`)));
}

/** Whether a plain bracket's matches are all there: a size it can have,
    and each round half of the one before. */
function isWholePlain(grid: NodeId[][]): boolean {
  const first = grid[0]?.length ?? 0;
  if (!(BRACKET_SIZES as readonly number[]).includes(first * 2) || grid.length !== roundsFor(first * 2)) return false;
  return grid.every((column, r) => column.length === first >> r && Array.from(column).every(Boolean));
}

/**
 * Puts a saved bracket back in order, or `null` when its matches don't
 * form a whole bracket (a size other than 4-256, a match missing, out of
 * place or there twice; for a filled-in one, `feedsFit`): there is no
 * telling what was meant, so the caller treats it as unreadable instead of
 * guessing.
 *
 * Repairs, each one fix, walked from the first round on so a fix flows
 * down the path: a box that isn't a match is dropped; a team's slot (the
 * first round's) with no player (or one another slot already has) gets a
 * new player with no name; a later slot that disagrees with the result before it is set
 * to it; a winner that isn't one of the match's two players, or a match
 * with a slot changed above, loses its result -- and with it everything
 * after (its winner's slot ahead now disagrees). Players no slot holds
 * are dropped, and the arrows are rebuilt from the matches.
 */
export function repairBracket(map: LinkMap, ids: BracketIds = NEW_IDS): { map: LinkMap; fixes: number } | null {
  let fixes = 0;
  const nodes: Record<NodeId, MapNode> = {};
  for (const node of Object.values(map.nodes)) {
    if (node.match) nodes[node.id] = node;
    else fixes++;
  }
  // Reads `nodes` as it is repaired below.
  const now: LinkMap = { ...map, nodes };
  const grid = matchGrid(now);
  if (!(hasOwnFeeds(now) ? feedsFit(now) : isWholePlain(grid))) return null;
  if (Object.keys(nodes).length !== grid.flat().length) return null;

  const players: Record<PlayerId, Player> = {};
  const saved = map.players ?? {};
  for (const column of grid) {
    for (const id of column) {
      const match = nodes[id].match!;
      const slots: [PlayerId | null, PlayerId | null] = [...match.slots];
      let changed = false;
      for (const s of [0, 1] as const) {
        let want: PlayerId | null;
        const feed = slotFeed(now, id, s, grid)!;
        if (feed.from === "team") {
          const player = slots[s];
          want = player && saved[player] && !players[player] ? player : ids.player();
          if (want !== player) players[want] = { id: want, name: "" };
          else players[want] = saved[want];
        } else {
          want = sentOn(nodes[feed.match].match!, feed.from);
        }
        if (want !== slots[s]) {
          slots[s] = want;
          changed = true;
        }
      }
      const winnerOk =
        match.winner === null || (!changed && slots.includes(match.winner) && !slots.includes(null));
      if (changed || !winnerOk) fixes++;
      if (changed || !winnerOk) nodes[id] = { ...nodes[id], match: { ...match, slots, winner: winnerOk ? match.winner : null } };
    }
  }
  if (Object.keys(saved).length !== Object.keys(players).length) fixes++;
  const repaired = { ...map, nodes, players };
  const links = bracketLinks(repaired, ids.link);
  const sameLinks =
    Object.keys(links).length === Object.keys(map.links).length &&
    Object.values(links).every((l) => map.links[l.id]?.from === l.from && map.links[l.id]?.to === l.to);
  if (!sameLinks) fixes++;
  return fixes === 0 ? { map, fixes } : { map: { ...repaired, links }, fixes };
}

/** One player row of one match: where keyboard focus sits in a bracket. */
export interface RowSpot {
  readonly match: NodeId;
  readonly slot: Slot;
}

/** The keys that move between player rows: Enter is the same as the down arrow. */
export type RowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Enter";

/**
 * Where a key goes from a player row: down (the down arrow or Enter) and up
 * through the column (a match's two rows, then the match below or above),
 * right to the match this one's winner moves on to, left back to the match
 * feeding this row. Left and right always land on that match's top row
 * (the owner's rule), so the next press of down reaches the bottom one.
 * `null` at an edge.
 */
export function rowAfterKey(map: LinkMap, from: RowSpot, key: RowKey): RowSpot | null {
  const match = matchOf(map, from.match);
  if (!match) return null;
  const column = matchGrid(map)[match.round - 1];
  if (key === "ArrowUp" || key === "ArrowDown" || key === "Enter") {
    const step = key === "ArrowUp" ? -1 : 1;
    const place = match.index * 2 + from.slot + step;
    const id = column[place >> 1];
    return place >= 0 && id ? { match: id, slot: (place & 1) as Slot } : null;
  }
  if (key === "ArrowRight") {
    const next = nextMatch(map, from.match);
    return next ? { match: next.id, slot: 0 } : null;
  }
  const feed = slotFeed(map, from.match, from.slot);
  return feed && feed.from !== "team" ? { match: feed.match, slot: 0 } : null;
}

/** Where the row keys start when no row has keyboard focus yet (after
    typing a name, or a click on the page): the top row of `selected` if it
    is a match, else the bracket's first slot (the first one shown when the
    first rounds are hidden: pass the map as it shows). */
export function startRow(map: LinkMap, selected: NodeId | null): RowSpot | null {
  if (selected && matchOf(map, selected)) return { match: selected, slot: 0 };
  const first = matchGrid(map).find((column) => column)?.[0];
  return first ? { match: first, slot: 0 } : null;
}

/** A match in words, for the status line: "Ann v Bob" ("—" for an empty
    slot). A bracket's boxes have no names of their own. */
export function matchTitle(map: LinkMap, id: NodeId): string {
  const match = matchOf(map, id);
  return match ? match.slots.map((p) => playerName(map, p) || "—").join(" v ") : "";
}
