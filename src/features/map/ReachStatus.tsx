import { ChevronDown, ChevronRight, Lightbulb } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";

import { isLoserLink, matchTitle } from "../../domain/bracket";
import { REACH_MEANINGS, reachCounts } from "../../domain/reach";
import type { MapKind } from "../../domain/types";
import { useGallery } from "../../store/gallery";
import { useMapStore } from "../../store/mapStore";
import { selectFocus, selectReach } from "../../store/selectors";
import { useUiPrefs } from "../../store/uiPrefs";
import styles from "./ReachStatus.module.css";

/** What the status line says while nothing is selected. */
const HINTS: Record<MapKind, string> = {
  connections:
    "Click any box to see what it needs and what breaks without it. Double-click the paper to add a box, or use + on a box for one linked from it (Enter after its name adds the next). Drag from a box's edge onto another box to connect them, or onto the paper for a new linked box; click an arrow, then drag its ends to reconnect it; drag across the paper to select several. Copy a list of lines anywhere and paste it here (Ctrl+V): each line becomes a box, under the selected box if there is one.",
  tree: "Tree rules on. Click a box to see the way that leads to it and what comes after. Use + on a box (or drag its dot onto the paper) to add a child; drag the dot onto another box to give it a second parent; drag a box onto another (or between two), or an arrow's end onto a box, to move it there; drag across the paper to select several. Select a box and paste a copied list of lines (Ctrl+V): each line becomes a child.",
  steps: "Steps: click a step to see what comes before and after it.",
  bracket: "Bracket: click a player to make them the winner of their match.",
};

/** A tree linked to BoardKit: no second way in, and cards (level 3) take no
    next steps, so its hint leaves both out. */
const LINKED_HINT =
  "Tree rules on, shared with BoardKit. Click a box to see the way that leads to it and what comes after. Use + on the board or a list (or drag its dot onto the paper) to add a child: the board's children are lists in BoardKit, a list's are cards. Drag a card onto another list (or between two cards) to move it there; drag across the paper to select several.";

/**
 * The status line's words: a hint while nothing is selected, how many boxes
 * while several are picked, otherwise the selected box's name and its two
 * counts, each with a swatch in its
 * highlight colour (as in the prototype). The words for each count depend
 * on the map's kind (`REACH_MEANINGS`).
 *
 * A box in both groups (in a loop) counts only under teal, matching how it
 * is drawn (see `reachCounts`).
 */
export function ReachStatus() {
  const reach = useMapStore(selectReach);
  const kind = useMapStore((s) => s.map.kind);
  const linked = useMapStore((s) => s.map.linkedBoard !== undefined);
  // A bracket's match goes by its players ("Ann v Bob"); the hovered one
  // while there is one, as the highlight shows it.
  const name = useMapStore((s) => {
    const focus = selectFocus(s);
    return !focus ? undefined : s.map.kind === "bracket" ? matchTitle(s.map, focus) : s.map.nodes[focus]?.name;
  });
  const hasLosers = useMapStore((s) => s.map.kind === "bracket" && Object.values(s.map.links).some((l) => isLoserLink(s.map, l)));
  const picked = useMapStore((s) => s.group.length);
  // A first visit (the untouched starter example) or an empty map points
  // to the gallery, where the examples are: one click to another one.
  const offerTemplates = useMapStore((s) => s.starter === s.map.id || isEmpty(s.map.nodes));

  // A bracket's picked matches light their paths (see `selectReach`), so
  // they read like one selected match (the hovered one's name while there
  // is one); matches don't move, so no drag hint.
  const group = picked > 1 && kind === "bracket" && !name;
  if (picked > 1 && kind !== "bracket") {
    return (
      <>
        <span className={styles.who}>{picked} boxes selected</span>
        <span className={styles.hint}>Drag any of them to move them together · Shift+click adds or removes a box</span>
      </>
    );
  }

  if (!reach) {
    return (
      <Tips>
        <span className={styles.hint}>{linked ? LINKED_HINT : hasLosers ? `${HINTS[kind]} A dashed line shows where the loser goes.` : HINTS[kind]}</span>
        {offerTemplates && (
          <button type="button" className={styles.templates} onClick={() => useGallery.getState().setOpen(true)}>
            Start from a template or example…
          </button>
        )}
      </Tips>
    );
  }
  const counts = reachCounts(reach);
  const words = REACH_MEANINGS[kind];
  return (
    <>
      <span className={styles.who}>{group ? `${picked} matches selected` : name || "Untitled"}</span>
      <span className={styles.chip}>
        <span className={styles.swatch} data-kind="teal" />
        {words.tealWords(counts.teal)}
      </span>
      {words.orangeWords && (
        <span className={styles.chip}>
          <span className={styles.swatch} data-kind="orange" />
          {words.orangeWords(counts.orange)}
        </span>
      )}
    </>
  );
}

/** From this window width up the tips start open; below it they start
    closed, so a narrow window's map starts higher (owner, 2026-10-19). */
const TIPS_OPEN_FROM = 700;
const WIDE = `(min-width: ${TIPS_OPEN_FROM}px)`;

function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const isWide = () => window.matchMedia(WIDE).matches;

/**
 * The hint behind a small "Tips" toggle: open or closed as the user last
 * chose (remembered for the browser, `uiPrefs`), else by the window's
 * width. A view preference only: it never touches a map.
 */
function Tips({ children }: { children: ReactNode }) {
  const choice = useUiPrefs((s) => s.tips);
  const setTips = useUiPrefs((s) => s.setTips);
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true);
  const open = choice ? choice === "open" : wide;
  return (
    <>
      <button
        type="button"
        className={styles.tipsToggle}
        aria-expanded={open}
        title={open ? "Hide the tips" : "Show the tips"}
        onClick={() => setTips(open ? "closed" : "open")}
      >
        <Lightbulb size={12} aria-hidden />
        Tips
        {open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
      </button>
      {open && children}
    </>
  );
}

function isEmpty(record: object): boolean {
  for (const _ in record) return false;
  return true;
}
