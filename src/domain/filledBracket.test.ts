import { describe, expect, it } from "vitest";

import {
  bracketLinks,
  champion,
  firstRoundSlots,
  homeSlot,
  isLoserLink,
  loserSlotText,
  matchGrid,
  matchOf,
  pickWinner,
  playerName,
  repairBracket,
  roundTitles,
  rowAfterKey,
} from "./bracket";
import { bracketDecor, layoutBracket, pinnedRounds } from "./bracketLayout";
import { mapRoutes } from "./bracketRoutes";
import { fillBracket, type FilledBracket } from "./filledBracket";
import type { Box } from "./geometry";
import { EMPTY_HISTORY, record, undo } from "./history";
import { asMapId } from "./ids";
import { moveNodes } from "./map";
import { mergeMaps } from "./merge";
import { readMap, serializeMap } from "./persistence";
import { linkHighlight, reachOf } from "./reach";
import { hidableRounds, shownMap } from "./shown";
import { footballCup, nbaConference, nbaPlayoffs } from "./testBrackets";
import type { LinkMap, NodeId } from "./types";

const PAGE = { width: 800, height: 600 };
const ROUTES = {
  arrow: { gap: 4, headLength: 9, headWidth: 8 },
  twinOffset: 10,
  elbow: { corner: 10, minGap: 16, entrySpread: 14, lane: 24, sideGap: 32, stagger: 8 },
};
const OPTIONS = { columnGap: 32, rowGap: 64, fallbackSize: { width: 168, height: 70 } };

function fill(filled: FilledBracket): LinkMap {
  const made = fillBracket(asMapId("m"), PAGE, filled);
  if ("refused" in made) throw new Error(made.refused);
  return made.map;
}
const refusal = (filled: FilledBracket) => {
  const made = fillBracket(asMapId("m"), PAGE, filled);
  return "refused" in made ? made.refused : null;
};

const pair = (map: LinkMap, id: NodeId) => matchOf(map, id)!.slots.map((p) => playerName(map, p) || "—").join(" v ");
/** Every match, round by round, as "Ann v Bob", its winner starred. */
const board = (map: LinkMap) =>
  matchGrid(map).map((column) =>
    column.map((id) => matchOf(map, id)!.slots.map((p) => (playerName(map, p) || "—") + (p && p === matchOf(map, id)!.winner ? "*" : "")).join(" v ")),
  );
/** The match where `a` and `b` meet, as things stand. */
const meeting = (map: LinkMap, a: string, b: string): NodeId => {
  const id = matchGrid(map).flat().find((m) => pair(map, m) === `${a} v ${b}` || pair(map, m) === `${b} v ${a}`);
  if (!id) throw new Error(`${a} and ${b} don't meet`);
  return id;
};
/** `winner` clicked in their match with `loser`. */
function click(map: LinkMap, winner: string, loser: string) {
  const id = meeting(map, winner, loser);
  const slot = matchOf(map, id)!.slots.findIndex((p) => playerName(map, p) === winner);
  return pickWinner(map, id, slot as 0 | 1)!;
}
const play = (map: LinkMap, ...results: [string, string][]) => results.reduce((m, [w, l]) => click(m, w, l).map, map);
const reload = (map: LinkMap) => readMap(JSON.parse(JSON.stringify(serializeMap(map))), PAGE);

const PLAY_IN: [string, string][] = [["Warriors", "Grizzlies"], ["Kings", "Mavericks"], ["Grizzlies", "Kings"]];

describe("an NBA conference with its play-in", () => {
  it("starts with seeds 1 to 6 waiting in round 1, top to bottom as drawn", () => {
    expect(board(fill(nbaConference()))).toEqual([
      ["Kings v Mavericks", "Warriors v Grizzlies"],
      ["— v —"],
      ["Thunder v —", "Nuggets v Clippers", "Lakers v Wolves", "Rockets v —"],
      ["— v —", "— v —"],
      ["— v —"],
    ]);
  });

  it("sends the 7 v 8 winner to seed 2 and its loser to the last game", () => {
    const map = click(fill(nbaConference()), "Warriors", "Grizzlies").map;
    expect(board(map)[1]).toEqual(["Grizzlies v —"]);
    expect(board(map)[2]).toEqual(["Thunder v —", "Nuggets v Clippers", "Lakers v Wolves", "Rockets v Warriors"]);
    const done = play(map, ["Kings", "Mavericks"], ["Grizzlies", "Kings"]);
    expect(board(done)[2][0]).toBe("Thunder v Grizzlies");
  });

  it("the other team switches both ways on; the same team again takes both back", () => {
    const map = click(fill(nbaConference()), "Warriors", "Grizzlies").map;
    const switched = click(map, "Grizzlies", "Warriors");
    expect(switched.cleared).toBe(0);
    expect(board(switched.map)[1]).toEqual(["Warriors v —"]);
    expect(board(switched.map)[2][3]).toBe("Rockets v Grizzlies");
    expect(board(click(map, "Warriors", "Grizzlies").map)).toEqual(board(fill(nbaConference())));
  });

  it("a changed 7 v 8 clears every later result that stood on it, and no others", () => {
    const map = play(
      fill(nbaConference()),
      ...PLAY_IN,
      ["Thunder", "Grizzlies"],
      ["Nuggets", "Clippers"],
      ["Lakers", "Wolves"],
      ["Rockets", "Warriors"],
      ["Thunder", "Nuggets"],
      ["Lakers", "Rockets"],
      ["Thunder", "Lakers"],
    );
    expect(playerName(map, champion(map))).toBe("Thunder");
    const { map: changed, cleared } = click(map, "Grizzlies", "Warriors");
    // The last play-in game, 1 v 8, 2 v 7, both semifinals and the final.
    expect(cleared).toBe(6);
    expect(board(changed)).toEqual([
      ["Kings* v Mavericks", "Warriors v Grizzlies*"],
      ["Warriors v Kings"],
      ["Thunder v —", "Nuggets* v Clippers", "Lakers* v Wolves", "Rockets v Grizzlies"],
      ["— v Nuggets", "Lakers v —"],
      ["— v —"],
    ]);
  });

  it("a changed last game leaves the 7 v 8 winner's way alone", () => {
    const map = play(fill(nbaConference()), ...PLAY_IN, ["Rockets", "Warriors"], ["Thunder", "Grizzlies"]);
    const { map: changed, cleared } = click(map, "Kings", "Grizzlies");
    expect(cleared).toBe(1);
    expect(board(changed)[2]).toEqual(["Thunder v Kings", "Nuggets v Clippers", "Lakers v Wolves", "Rockets* v Warriors"]);
  });

  it("is saved and loaded again as it is, half played or whole", () => {
    let map = fill(nbaConference());
    expect(reload(map)).toEqual({ status: "ok", map });
    for (const [w, l] of PLAY_IN) {
      map = click(map, w, l).map;
      expect(reload(map)).toEqual({ status: "ok", map });
    }
    expect(repairBracket(map)).toEqual({ map, fixes: 0 });
  });

  it("damaged: a loser's slot holding the winner is put right; a match gone makes it unreadable", () => {
    const map = click(fill(nbaConference()), "Warriors", "Grizzlies").map;
    const last = matchGrid(map)[1][0];
    const match = matchOf(map, last)!;
    const wrong = { ...map, nodes: { ...map.nodes, [last]: { ...map.nodes[last], match: { ...match, slots: [match.slots[0] && matchOf(map, meeting(map, "Warriors", "Grizzlies"))!.winner, null] as const } } } };
    const read = reload(wrong as LinkMap);
    expect(read).toMatchObject({ status: "repaired", fixes: 1 });
    expect(read.status === "repaired" && board(read.map)).toEqual(board(map));
    const { [last]: _, ...nodes } = map.nodes;
    expect(reload({ ...map, nodes })).toEqual({ status: "unreadable" });
  });

  it("the path back follows the way each team really took", () => {
    const map = play(fill(nbaConference()), ...PLAY_IN);
    const lit = (id: NodeId, slot: 0 | 1 | null) => {
      const reach = reachOf(map, id, slot)!;
      return {
        matches: [...reach.teal].map((m) => pair(map, m)).sort(),
        lines: Object.values(map.links).filter((l) => linkHighlight(reach, l) === "teal").map((l) => `${pair(map, l.from)} > ${pair(map, l.to)}`).sort(),
      };
    };
    // Seed 8 lost 7 v 8, then won the last game.
    expect(lit(meeting(map, "Thunder", "Grizzlies"), 1)).toEqual({
      matches: ["Grizzlies v Kings", "Warriors v Grizzlies"],
      lines: ["Grizzlies v Kings > Thunder v Grizzlies", "Warriors v Grizzlies > Grizzlies v Kings"],
    });
    expect(lit(meeting(map, "Rockets", "Warriors"), null)).toEqual({
      matches: ["Warriors v Grizzlies"],
      lines: ["Warriors v Grizzlies > Rockets v Warriors"],
    });
    expect(lit(meeting(map, "Thunder", "Grizzlies"), 0).matches).toEqual([]);
  });

  it("lights only the line taken where the winner's and the loser's ways meet again", () => {
    // Kings win the last game, so nobody took 7 v 8's losing way to 1 v 8.
    const map = play(fill(nbaConference()), PLAY_IN[0], PLAY_IN[1], ["Kings", "Grizzlies"], ["Kings", "Thunder"], ["Nuggets", "Clippers"], ["Kings", "Nuggets"], ["Lakers", "Wolves"], ["Warriors", "Rockets"], ["Warriors", "Lakers"]);
    const reach = reachOf(map, meeting(map, "Kings", "Warriors"))!;
    const line = Object.values(map.links).find((l) => isLoserLink(map, l))!;
    expect(reach.teal.has(line.from) && reach.teal.has(line.to)).toBe(true);
    expect(linkHighlight(reach, line)).toBe("plain");
  });

  it("says whose loser an empty slot waits for", () => {
    const map = fill(nbaConference());
    const last = matchGrid(map)[1][0];
    expect(loserSlotText(map, last, 0)).toBe("Loser of Warriors v Grizzlies");
    expect(loserSlotText(map, last, 1)).toBeNull();
    expect(loserSlotText(click(map, "Warriors", "Grizzlies").map, last, 0)).toBeNull();
  });

  it("marks the better seed at home once both teams are known", () => {
    const map = fill(nbaConference());
    const last = matchGrid(map)[1][0];
    expect(homeSlot(map, meeting(map, "Warriors", "Grizzlies"))).toBe(0);
    expect(homeSlot(map, last)).toBeNull();
    const done = play(map, ...PLAY_IN, ["Clippers", "Nuggets"], ["Grizzlies", "Thunder"]);
    expect(homeSlot(done, last)).toBe(0);
    // Seed 8 against seed 5, drawn below: the bottom team is at home.
    expect(homeSlot(done, meeting(done, "Grizzlies", "Clippers"))).toBe(1);
    const noRule = nbaConference();
    const plain = fill({ ...noRule, rounds: noRule.rounds.map((r) => ({ ...r, matches: r.matches.map(({ home: _, ...m }) => m) })) });
    expect(homeSlot(plain, meeting(plain, "Warriors", "Grizzlies"))).toBeNull();
  });

  it("the row keys go left along the losing way too, and a paste walks every team's slot", () => {
    const map = fill(nbaConference());
    const last = matchGrid(map)[1][0];
    expect(rowAfterKey(map, { match: last, slot: 0 }, "ArrowLeft")).toEqual({ match: meeting(map, "Warriors", "Grizzlies"), slot: 0 });
    expect(rowAfterKey(map, { match: meeting(map, "Warriors", "Grizzlies"), slot: 0 }, "ArrowRight")).toEqual({ match: meeting(map, "Rockets", "—"), slot: 0 });
    expect(firstRoundSlots(map).map((s) => playerName(map, s.player))).toEqual(["Kings", "Mavericks", "Warriors", "Grizzlies", "Thunder", "Nuggets", "Clippers", "Lakers", "Wolves", "Rockets"]);
  });
});

describe("undo and two tabs, after the page moved the matches", () => {
  /** The bracket laid out again since (its first rounds hidden, say). */
  const moved = (map: LinkMap) => moveNodes(map, new Map(matchGrid(map).flat().map((id, i) => [id, { x: 7 * i, y: 3 * i }])));

  it("undoes a result with everything it cleared", () => {
    const before = play(fill(nbaConference()), ...PLAY_IN, ["Rockets", "Warriors"], ["Thunder", "Grizzlies"]);
    const after = click(before, "Grizzlies", "Warriors").map;
    const back = undo(record(EMPTY_HISTORY, before, after), moved(after))!;
    expect(back.conflicts).toEqual([]);
    expect(board(back.map)).toEqual(board(before));
  });

  it("keeps the results two tabs picked in different matches", () => {
    const map = fill(nbaConference());
    const merged = mergeMaps(map, click(map, "Warriors", "Grizzlies").map, click(map, "Kings", "Mavericks").map);
    expect(merged.conflicts).toEqual([]);
    expect(board(merged.map)).toEqual(board(play(map, ["Warriors", "Grizzlies"], ["Kings", "Mavericks"])));
  });

  it("a result that stood on one the other tab changed is cleared", () => {
    const map = play(fill(nbaConference()), ...PLAY_IN);
    const merged = mergeMaps(map, click(map, "Thunder", "Grizzlies").map, click(map, "Kings", "Grizzlies").map).map;
    expect(board(merged)[2][0]).toBe("Thunder v Kings");
  });
});

describe("8 play-offs into a last 16 where 8 teams wait", () => {
  it("takes the played tie's result and text, and names the rounds", () => {
    const map = fill(footballCup());
    const tie = meeting(map, "Team 9", "Team 10");
    expect(matchOf(map, tie)!.hover).toBe("Team 10 won 4-3 over two games");
    expect(board(map)[1].slice(0, 2)).toEqual(["Team 1 v Team 10", "Team 2 v —"]);
    expect(matchGrid(map).map((c) => c.length)).toEqual([8, 8, 4, 2, 1]);
    expect(roundTitles(map)).toEqual(["Play-offs", "Round of 16", "Quarterfinals", "Semifinals", "Final"]);
    expect(reload(map)).toEqual({ status: "ok", map });
  });

  it("can hide every round but the last", () => {
    const map = fill(footballCup());
    expect(hidableRounds(map)).toBe(4);
    expect(Object.keys(shownMap(map, 1).nodes)).toHaveLength(15);
  });
});

describe("a list with a mistake", () => {
  const cup = footballCup();
  const withFirst = (change: object): FilledBracket => ({
    ...cup,
    rounds: cup.rounds.map((r, i) => (i ? r : { ...r, matches: r.matches.map((m, k) => (k ? m : { ...m, ...change })) })),
  });
  it("is refused, saying what is wrong", () => {
    expect(refusal({ ...cup, teams: [...cup.teams, { key: "t1", name: "Again" }] })).toContain("listed twice");
    expect(refusal({ ...cup, teams: [...cup.teams, { key: "t99", name: "Nobody" }] })).toContain("in no match");
    expect(refusal(withFirst({ slots: [{ team: "t11" }, { team: "t10" }] }))).toContain("two places");
    expect(refusal(withFirst({ slots: [{ team: "nope" }, { team: "t10" }] }))).toContain("isn't listed");
    expect(refusal(withFirst({ winner: "t1" }))).toContain("can't have been won");
    expect(refusal({ ...cup, rounds: cup.rounds.slice(0, 1), teams: cup.teams.slice(8) })).toBeNull(); // eight finals side by side fit
    expect(refusal({ ...cup, rounds: [] , teams: [] })).toContain("don't fit");
    // A winner sent to two matches.
    const twice = { ...cup, rounds: cup.rounds.map((r, i) => (i === 4 ? { matches: [{ key: "f0", slots: [{ winnerOf: "s0" }, { winnerOf: "s0" }] as const }] } : r)) };
    expect(refusal(twice)).toContain("don't fit");
  });
});

/** Every match's box, as Tidy up lays the bracket out. */
function boxesOf(map: LinkMap): Map<NodeId, Box> {
  const { positions } = layoutBracket(map, new Map(), OPTIONS);
  return new Map([...positions].map(([id, center]) => [id, { center, size: OPTIONS.fallbackSize }]));
}

/** A loser sent three rounds on, past matches that sit in its way. */
function farLoser(): FilledBracket {
  const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
  const t = (team: string) => ({ team });
  return {
    name: "Far",
    teams: names.map((key) => ({ key, name: key })),
    rounds: [
      { matches: [{ key: "1", slots: [t("a"), t("b")] }, { key: "2", slots: [t("c"), t("d")] }, { key: "3", slots: [t("e"), t("f")] }] },
      { matches: [{ key: "4", slots: [{ winnerOf: "1" }, t("g")] }, { key: "5", slots: [{ winnerOf: "2" }, t("h")] }, { key: "6", slots: [t("i"), t("j")] }] },
      { matches: [{ key: "7", slots: [{ winnerOf: "4" }, { winnerOf: "5" }] }, { key: "8", slots: [{ winnerOf: "6" }, t("k")] }] },
      { matches: [{ key: "9", slots: [{ winnerOf: "8" }, { loserOf: "1" }] }, { key: "10", slots: [{ winnerOf: "3" }, t("l")] }] },
      { matches: [{ key: "11", slots: [{ winnerOf: "7" }, { winnerOf: "9" }] }] },
      { matches: [{ key: "12", slots: [{ winnerOf: "11" }, { winnerOf: "10" }] }, { key: "third", slots: [{ loserOf: "11" }, { loserOf: "10" }] }] },
    ],
  };
}

describe.each([
  ["an NBA conference", nbaConference()],
  ["the NBA playoffs", nbaPlayoffs()],
  ["a football cup", footballCup()],
  ["a loser sent far, and a match for third place", farLoser()],
])("on the page: %s", (_, filled) => {
  const map = fill(filled);

  it.each([0, 1, 2])("no two matches overlap (%i rounds hidden)", (hidden) => {
    const boxes = [...boxesOf(shownMap(map, hidden)).values()];
    expect(boxes.length).toBeGreaterThan(0);
    for (const [i, p] of boxes.entries()) {
      for (const q of boxes.slice(i + 1)) {
        expect(Math.abs(p.center.x - q.center.x) >= 168 || Math.abs(p.center.y - q.center.y) >= 70).toBe(true);
      }
    }
  });

  it("every line, the losers' too, reaches its match without crossing another", () => {
    const boxes = boxesOf(map);
    const links = Object.values(map.links);
    expect(links.filter((l) => isLoserLink(map, l))).toHaveLength(filled.rounds.flatMap((r) => r.matches.flatMap((m) => m.slots)).filter((s) => "loserOf" in s).length);
    const routes = mapRoutes(map, links, boxes, ROUTES);
    for (const link of links) {
      const { points } = routes.get(link.id)!;
      const to = boxes.get(link.to)!;
      expect(points[0].x).toBe(boxes.get(link.from)!.center.x + 84);
      expect(points.at(-1)!.x).toBe(to.center.x - 84);
      expect(Math.abs(points.at(-1)!.y - to.center.y)).toBeLessThan(35);
      for (const [i, b] of points.slice(1).entries()) {
        const a = points[i];
        expect(a.x === b.x || Math.abs(a.y - b.y) < 0.01, "right angles only").toBe(true);
        for (const { center, size } of boxes.values()) {
          const inside =
            Math.max(a.x, b.x) > center.x - size.width / 2 && Math.min(a.x, b.x) < center.x + size.width / 2 &&
            Math.max(a.y, b.y) > center.y - size.height / 2 && Math.min(a.y, b.y) < center.y + size.height / 2;
          expect(inside, "a line runs over a match").toBe(false);
        }
      }
    }
  });

  it("every round has its heading, and the Champion box is level with the final", () => {
    const boxes = boxesOf(map);
    const decor = bracketDecor(map, boxes, 16);
    expect(decor.headings).toHaveLength(filled.rounds.length);
    expect(decor.champion!.y).toBe(boxes.get(matchGrid(map).at(-1)![0])!.center.y);
  });

  it("its later rounds can be pinned, packed with no overlap", () => {
    const pins = pinnedRounds(map, new Map(), OPTIONS.fallbackSize, 3, { top: 0, height: 900 }, 60, 32);
    const grid = matchGrid(map).slice(2);
    expect(pins.size).toBe(grid.flat().length);
    for (const column of grid) {
      const ys = column.map((id) => pins.get(id)!);
      for (const [i, y] of ys.slice(1).entries()) expect(y - ys[i]).toBeGreaterThanOrEqual(102);
    }
  });
});

describe("a bracket made by hand and saved before filled-in ones existed", () => {
  // Written by v0.0.120: 4 players, both semifinals played.
  const SAVED =
    '{"version":1,"map":{"id":"m","name":"Cup","kind":"bracket","page":{"width":1,"height":1},"direction":"LR","arrowLength":47,"arrowStyle":"elbow","labelStyle":"linkkit","nodes":{"n3":{"id":"n3","name":"","x":0,"y":0,"color":null,"status":null,"match":{"round":1,"index":0,"slots":["p1","p2"],"winner":"p1"}},"n6":{"id":"n6","name":"","x":0,"y":0,"color":null,"status":null,"match":{"round":1,"index":1,"slots":["p4","p5"],"winner":"p5"}},"n7":{"id":"n7","name":"","x":0,"y":0,"color":null,"status":null,"match":{"round":2,"index":0,"slots":["p1","p5"],"winner":null}}},"links":{"l8":{"id":"l8","from":"n3","to":"n7","label":""},"l9":{"id":"l9","from":"n6","to":"n7","label":""}},"order":{},"hideCut":false,"collapsed":[],"trash":[],"players":{"p1":{"id":"p1","name":"P0"},"p2":{"id":"p2","name":"P1"},"p4":{"id":"p4","name":"P2"},"p5":{"id":"p5","name":"P3"}}}}';

  it("loads and saves to the very same text, its lines and rounds as before", () => {
    const read = readMap(JSON.parse(SAVED), PAGE);
    expect(read.status).toBe("ok");
    if (read.status !== "ok") return;
    expect(JSON.stringify(serializeMap(read.map))).toBe(SAVED);
    expect(roundTitles(read.map)).toEqual(["Semifinals", "Final"]);
    expect(board(read.map)).toEqual([["P0* v P1", "P2 v P3*"], ["P0 v P3"]]);
    expect(bracketLinks(read.map, () => { throw new Error("a line was missing"); })).toEqual(read.map.links);
  });
});
