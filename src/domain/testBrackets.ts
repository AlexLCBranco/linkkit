import type { FilledBracket, FilledMatch, FilledTeam } from "./filledBracket";

/** Filled-in brackets shared by the tests (unit and e2e). */

const EAST = ["Celtics", "Knicks", "Cavaliers", "Bucks", "Pacers", "Magic", "Heat", "Hawks", "Bulls", "Raptors"];
const WEST = ["Thunder", "Rockets", "Lakers", "Nuggets", "Clippers", "Wolves", "Warriors", "Grizzlies", "Kings", "Mavericks"];

/** One conference, seeds 1 to 10: its rounds, first the play-in. Its match
    keys end in `end`. */
function conference(names: readonly string[], end: string, firstSeed: number) {
  const teams: FilledTeam[] = names.map((name, i) => ({ key: name, name, seed: firstSeed + 2 * i }));
  const seed = (n: number) => ({ team: names[n - 1] });
  const match = (key: string, ...slots: FilledMatch["slots"]): FilledMatch => ({ key: key + end, slots, home: "better-seed" });
  const won = (key: string) => ({ winnerOf: key + end });
  const rounds: FilledMatch[][] = [
    [match("7v8", seed(7), seed(8)), match("9v10", seed(9), seed(10))],
    [match("last", { loserOf: `7v8${end}` }, won("9v10"))],
    [
      match("1v8", seed(1), won("last")),
      match("4v5", seed(4), seed(5)),
      match("3v6", seed(3), seed(6)),
      match("2v7", seed(2), won("7v8")),
    ],
    [match("semi1", won("1v8"), won("4v5")), match("semi2", won("3v6"), won("2v7"))],
    [match("conf", won("semi1"), won("semi2"))],
  ];
  return { teams, rounds };
}

const ROUND_NAMES = ["Play-in", "Last spot", "Round 1", "Conference semifinals", "Conference finals"];

/** One NBA conference (the West) with its play-in: 10 teams, 10 matches. */
export function nbaConference(): FilledBracket {
  const { teams, rounds } = conference(WEST, "", 1);
  return { name: "NBA West", teams, rounds: rounds.map((matches, r) => ({ name: ROUND_NAMES[r], matches })) };
}

/** The whole NBA playoffs: both conferences and the Finals. */
export function nbaPlayoffs(): FilledBracket {
  const west = conference(WEST, "W", 1);
  const east = conference(EAST, "E", 2);
  return {
    name: "NBA playoffs",
    teams: [...west.teams, ...east.teams],
    rounds: [
      ...ROUND_NAMES.map((name, r) => ({ name, matches: [...west.rounds[r], ...east.rounds[r]] })),
      { name: "Finals", matches: [{ key: "finals", slots: [{ winnerOf: "confW" }, { winnerOf: "confE" }], home: "better-seed" }] },
    ],
  };
}

/** A football cup: 8 play-offs into a last 16 where 8 teams wait. The first
    play-off is played, over two games. */
export function footballCup(): FilledBracket {
  const teams = Array.from({ length: 24 }, (_, i) => ({ key: `t${i + 1}`, name: `Team ${i + 1}` }));
  const halves = (size: number, key: string, from: string): FilledMatch[] =>
    Array.from({ length: size }, (_, i) => ({ key: `${key}${i}`, slots: [{ winnerOf: `${from}${2 * i}` }, { winnerOf: `${from}${2 * i + 1}` }] }));
  return {
    name: "Cup",
    teams,
    rounds: [
      {
        name: "Play-offs",
        matches: Array.from({ length: 8 }, (_, i) => ({
          key: `po${i}`,
          slots: [{ team: `t${9 + 2 * i}` }, { team: `t${10 + 2 * i}` }],
          ...(i === 0 ? { winner: "t10", hover: "Team 10 won 4-3 over two games" } : {}),
        })),
      },
      { matches: Array.from({ length: 8 }, (_, i) => ({ key: `r16-${i}`, slots: [{ team: `t${i + 1}` }, { winnerOf: `po${i}` }] })) },
      { matches: halves(4, "q", "r16-") },
      { matches: halves(2, "s", "q") },
      { matches: halves(1, "f", "s") },
    ],
  };
}
