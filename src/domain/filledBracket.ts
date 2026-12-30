import { bracketLinks, feedsFit, matchGrid, setWinner, type BracketIds } from "./bracket";
import { matchRows } from "./bracketLayout";
import { createLinkId, createNodeId, createPlayerId } from "./ids";
import { cleanName, createMap } from "./map";
import type { LinkMap, MapId, MapNode, NodeId, Player, PlayerId, Size, SlotFeed } from "./types";

/**
 * A bracket made from a list of teams and matches instead of a size: the
 * NBA playoffs with their play-in, a cup whose best teams wait in a later
 * round. The gauntlet fills these in (`createFilledWhiteboardBracket`).
 *
 * The teams and matches go by keys the caller picks (any text, each once).
 * An example, the end of a conference's play-in:
 *
 *   rounds: [
 *     { name: "Play-in", matches: [
 *       { key: "7v8",  slots: [{ team: "LAL" }, { team: "GSW" }] },
 *       { key: "9v10", slots: [{ team: "SAC" }, { team: "DAL" }] } ] },
 *     { name: "Last spot", matches: [
 *       { key: "8th",  slots: [{ loserOf: "7v8" }, { winnerOf: "9v10" }] } ] },
 *     { name: "Round 1", matches: [
 *       { key: "1v8",  slots: [{ team: "OKC" }, { winnerOf: "8th" }] },
 *       { key: "2v7",  slots: [{ team: "HOU" }, { winnerOf: "7v8" }] } ] },
 *     { matches: [{ key: "final", slots: [{ winnerOf: "1v8" }, { winnerOf: "2v7" }] }] },
 *   ]
 */
export interface FilledBracket {
  readonly name: string;
  readonly teams: readonly FilledTeam[];
  /** First round first. The last one holds the final, as its first match
      (a match for third place may follow it). */
  readonly rounds: readonly FilledRound[];
}

export interface FilledTeam {
  readonly key: string;
  /** May be "" for one not known yet: it is typed in the bracket. */
  readonly name: string;
  /** How good the team is, 1 the best. Only `home` reads it: number the
      teams across the whole bracket if any two of them can meet. */
  readonly seed?: number;
}

export interface FilledRound {
  /** Its heading. Without one, the usual: "Semifinals", "Final", "Round 2". */
  readonly name?: string;
  readonly matches: readonly FilledMatch[];
}

export type FilledSlot = { readonly team: string } | { readonly winnerOf: string } | { readonly loserOf: string };

export interface FilledMatch {
  readonly key: string;
  /** Top and bottom. Winners and losers come from any earlier round. */
  readonly slots: readonly [FilledSlot, FilledSlot];
  /** The key of the team that won, when it has been played. */
  readonly winner?: string;
  /** Text shown while the mouse rests on the match ("5-3 over two games"). */
  readonly hover?: string;
  /** Who plays at home, marked "HOME": the team with the better seed. */
  readonly home?: "better-seed";
}

/** The filled-in bracket as a map, or why it can't be one, as text for the
    caller's own log (a mistake in the list, never the user's). */
export type FilledResult = { readonly map: LinkMap } | { readonly refused: string };

const NEW_IDS: BracketIds = { node: createNodeId, link: createLinkId, player: createPlayerId };

/**
 * Makes the map. The matches of a round may be listed in any order: they
 * end up top to bottom as they are drawn, so the keys and a paste go down
 * the page. `again`: the bracket this one takes the place of; its matches'
 * boxes are used again, so undoing the change is one step. No match has a
 * place on the page yet (`placeBracket`).
 */
export function fillBracket(id: MapId, page: Size, filled: FilledBracket, again: LinkMap | null = null, ids: BracketIds = NEW_IDS): FilledResult {
  const players: Record<PlayerId, Player> = {};
  const playerOf = new Map<string, PlayerId>();
  for (const { key, name, seed } of filled.teams) {
    if (playerOf.has(key)) return { refused: `Team "${key}" is listed twice.` };
    const player = ids.player();
    playerOf.set(key, player);
    players[player] = { id: player, name: cleanName(name), ...(seed === undefined ? {} : { seed }) };
  }

  // First under the callers' keys, to find where each match is drawn.
  const matches = new Map<string, FilledMatch>();
  const placed = new Set<string>();
  const byKey: Record<NodeId, MapNode> = {};
  for (const [r, round] of filled.rounds.entries()) {
    for (const [index, match] of round.matches.entries()) {
      if (matches.has(match.key)) return { refused: `Match "${match.key}" is listed twice.` };
      matches.set(match.key, match);
      for (const slot of match.slots) {
        if (!("team" in slot)) continue;
        if (!playerOf.has(slot.team)) return { refused: `Match "${match.key}" has a team that isn't listed: "${slot.team}".` };
        if (placed.has(slot.team)) return { refused: `Team "${slot.team}" starts in two places.` };
        placed.add(slot.team);
      }
      const feeds = match.slots.map(feedOf) as [SlotFeed, SlotFeed];
      const key = match.key as NodeId;
      byKey[key] = { id: key, name: "", x: 0, y: 0, color: null, status: null, match: { round: r + 1, index, slots: [null, null], winner: null, feeds } };
    }
  }
  const missing = filled.teams.find((t) => !placed.has(t.key));
  if (missing) return { refused: `Team "${missing.key}" is in no match.` };
  const blank: LinkMap = { ...createMap(id, filled.name, page, "bracket"), direction: "LR", arrowStyle: "elbow", players };
  const draft: LinkMap = { ...blank, nodes: byKey };
  if (matches.size === 0 || !feedsFit(draft)) {
    return { refused: "The matches don't fit together: each winner before the last round goes on to one later match, and each loser to one at most." };
  }

  // Then top to bottom as drawn, under their own ids.
  const rows = matchRows(draft, matchGrid(draft), 1);
  const oldGrid = again ? matchGrid(again) : [];
  const nodeOf = new Map<NodeId, NodeId>();
  const columns = matchGrid(draft).map((column) => [...column].sort((a, b) => rows.get(a)! - rows.get(b)!));
  for (const [r, column] of columns.entries()) for (const [i, key] of column.entries()) nodeOf.set(key, oldGrid[r]?.[i] ?? ids.node());
  const nodes: Record<NodeId, MapNode> = {};
  for (const column of columns) {
    for (const [index, key] of column.entries()) {
      const { slots, hover, home } = matches.get(key)!;
      const draftMatch = byKey[key].match!;
      const node = nodeOf.get(key)!;
      nodes[node] = {
        ...byKey[key],
        id: node,
        match: {
          ...draftMatch,
          index,
          slots: slots.map((s) => ("team" in s ? playerOf.get(s.team)! : null)) as [PlayerId | null, PlayerId | null],
          feeds: draftMatch.feeds!.map((f) => (f.from === "team" ? f : { ...f, match: nodeOf.get(f.match)! })) as [SlotFeed, SlotFeed],
          ...(hover ? { hover } : {}),
          ...(home ? { home } : {}),
        },
      };
    }
  }
  const named = filled.rounds.some((r) => r.name) ? { roundNames: filled.rounds.map((r) => cleanName(r.name ?? "")) } : {};
  let map: LinkMap = { ...blank, nodes, ...named };
  map = { ...map, links: bracketLinks({ ...map, links: again?.links ?? {} }, ids.link) };

  // The results already known, round by round.
  for (const key of columns.flat()) {
    const { winner } = matches.get(key)!;
    if (winner === undefined) continue;
    const played = playerOf.has(winner) ? setWinner(map, nodeOf.get(key)!, playerOf.get(winner)!) : null;
    if (!played) return { refused: `Match "${key}" can't have been won by "${winner}": it isn't one of its two teams, or one of them isn't known yet.` };
    map = played.map;
  }
  return { map };
}

function feedOf(slot: FilledSlot): SlotFeed {
  if ("team" in slot) return { from: "team" };
  return "winnerOf" in slot ? { from: "winner", match: slot.winnerOf as NodeId } : { from: "loser", match: slot.loserOf as NodeId };
}
