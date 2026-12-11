# Feature backlog — linkkit

Planned work only, nothing built. Shipped items move to `BUILT.md` (rules: CLAUDE.md, "Feature backlog, built list and ideas").
Specs are written here from Claude chat. Item IDs are LK-1 and up: a new item takes the highest LK number written anywhere in this file (its Dropped line too) or in BUILT.md, plus 1, so no number is skipped (never reused; LK is this repo's prefix, unique across the owner's repos).
Items are grouped in batches (`**Batch:**` line, set in Claude chat): one Claude Code session builds one batch, top batch first (rules: CLAUDE.md, "Batches").

## Ready

_(empty)_

### LK-2 — The name is written "LinkKit"
**In short:** Everywhere the app shows its own name it reads "LinkKit", and it writes "BoardKit" the same way.
**Batch:** A
From the owner, 2026-12-10 and 2026-12-11: "should be written like BacklogKit low caps feels stupid", "that should be a
standard for all apps", and "anything with kit should have the K of kit in caps".
Today: the browser tab and the app's texts say "Linkkit" and "Boardkit".
- Every text the owner reads (browser tab, header, buttons, messages, help, errors) says "LinkKit" and "BoardKit", and
  any other of his apps named there gets its capital K too.
- Nothing in addresses, file names, the repo name, package names or storage keys (`linkkit:…`) changes.
**Tests:** unit or e2e: the tab title reads "LinkKit"; a search of the built page's visible text finds no "Linkkit" and
no "Boardkit".
