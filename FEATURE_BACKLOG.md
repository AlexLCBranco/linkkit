# Feature backlog — linkkit

Planned work only, nothing built. Shipped items move to `BUILT.md` (rules: CLAUDE.md, "Feature backlog, built list and ideas").
Specs are written here from Claude chat. Item IDs are LK-1 and up: a new item takes the highest LK number written anywhere in this file (its Dropped line too) or in BUILT.md, plus 1, so no number is skipped (never reused; LK is this repo's prefix, unique across the owner's repos).
Items are grouped in batches (`**Batch:**` line, set in Claude chat): one Claude Code session builds one batch, top batch first (rules: CLAUDE.md, "Batches").
Dropped, never built, IDs not to be reused: LK-1 (the number was skipped when the first item, LK-2, was written on 2026-12-11; it was never an item).

## Ready

### LK-3 — A bracket can have a play-in, and teams that start in a later round
**In short:** A bracket can hold a game for the loser of an earlier game and teams that start in a later round, so the gauntlet can fill one with the NBA playoffs or a football cup.
Written by Claude Code on 2026-12-30 for gauntlet GT-154 and GT-155 (owner, 2026-12-28: "i need playable brackets like that for the gauntlet too thats one of the things that linkkit does well"). Not yet confirmed by the owner.
**What is missing today (checked on v0.0.120):** `src/domain/bracket.ts` fills every place after round 1 with the WINNER of one fixed earlier match, and a match sends a player to one place only. A 7 v 8 loser put in the play-in's last game is replaced by the winner when the map is loaded (`repairBracket`). A team waiting in round 2 is removed the same way. Sizes are 4 to 256, every round half of the one before.
**What:**
1. A place in a match can be filled by the winner of an earlier match, by its loser, or by a team that starts there. So one match can send its winner to one match and its loser to another (7 v 8: the winner is seed 7, the loser plays the winner of 9 v 10 for seed 8).
2. Rounds need not halve: a play-in or a play-off round can come before a round where other teams start. The page draws it with no overlaps, and the lines show where the loser goes too.
3. A click, a click again, the other team, the hover path and undo work as today, along both the winner's and the loser's way: changing a result clears every later result that stood on it, no others. Load and repair keep such a bracket as it is.
4. The one who fills it in can give each round its name ("Play-in"), each match a text for its hover (a two-legged tie's aggregate), and each match a rule for who plays at home (the better seed), shown as a small "HOME" beside that team.
5. For the gauntlet (`src/app/whiteboard`): a way to make a stored map from a filled-in bracket (teams, matches, results already known), and to put an existing one back to that.
6. Brackets made by hand, and those already saved, stay exactly as they are.
**Tests:** unit: an NBA conference with its play-in (pick, switch, take back, what is cleared; saved and loaded again); 8 play-off matches into a last 16 where 8 teams wait; an old saved bracket unchanged. e2e: play an NBA bracket to a champion, change the 7 v 8 result, undo, reload.
