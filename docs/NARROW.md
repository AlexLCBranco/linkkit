# Smaller windows: what LinkKit gives up (LK-4)

The rules are calendarkit's (its `docs/NARROW.md`, CK-201). The owner's standing rule (2026-12-31), word for word: "a public
version of any of his sites must work on every screen size, because it is public; a private site only has to fit the screens
he uses". LinkKit runs inside the gauntlet, which has no public version, so it fits his screens. Its one public page is
"LinkKit moved" on the old address: that one fits every screen from 360 to 2560 px wide.

Checked by `e2e/narrow.e2e.ts` (what does not fit: `e2e/fit.ts`) at 1900 x 870, 1536 x 890, 1366 x 890, **1280 x 890** (his
small monitor, measured in calendarkit), 1280 x 650, 960 x 870 and 650 (half of the big screen), 640 x 870 and 650 (half of
the small one). A new page, panel, menu or window goes on its list. `NARROW_LOOK=<folder>` saves a picture of each.

What gives way, in order: empty space; then words beside an icon (the tooltip says them); then a second line. The header is
never more than two lines. The map itself is not squeezed: one that is bigger than the window scrolls, as always.

| Part | 1280 (under 1540) | 960 (under 1200) | 640 (under 760) |
|---|---|---|---|
| Header | less space between buttons; a long map name ends in "…" sooner | also: "Top-down", "Left-right", "Copy image", "Export" and "Hide cut" are icons | the same, on two lines |
| Header, a map shared with BoardKit | the words "Linked to BoardKit" (its icon and "Open in BoardKit" stay) | the same; may take two lines | the same |
| Tips | nothing | nothing | closed until you open them (as before) |
| Map menu | nothing | nothing | opens at the window's left edge, so its next menu fits beside it |
| Bar for several picked boxes | nothing | nothing | the words "Copy image" (the icon stays) |
| Every other panel, menu, window and warning | nothing | nothing | nothing |

At every size, the big window too: a long map name in the menu ends in "…" (point at it to read it all), a tall window
scrolls inside (its title and × stay), and a short message stands above the bar for picked boxes, not on it.

The gauntlet's whiteboard does not change: the rules for the bar and the messages hold only on LinkKit's own page
(`data-standalone`, set in `src/app/App.tsx`).

Each page at 1280 x 890: `docs/narrow-1280.jpg` (made-up maps).
