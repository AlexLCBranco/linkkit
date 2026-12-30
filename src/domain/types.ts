/**
 * The map's data model. Pure types: no React, no store.
 *
 * Normalised like TreeKit: flat `Record<id, entity>` maps. A node never
 * lists its links and a link never contains its nodes, so lookups are O(1),
 * one box's component can re-render alone, and deletes are cheap.
 *
 * The model is deliberately generic -- boxes, arrows, a `kind` -- so a
 * future tree or flowchart is the same data with a different rule set
 * (`rules.ts`), not a different shape.
 */

type Brand<T, B extends string> = T & { readonly __brand: B };

export type MapId = Brand<string, "MapId">;
export type NodeId = Brand<string, "NodeId">;
export type LinkId = Brand<string, "LinkId">;
export type PlayerId = Brand<string, "PlayerId">;

/** Which rule set a map follows: "connections" (anything may need
    anything, loops allowed) or "tree" (a decision tree: one start, each
    step leads on to the next, no loops) or "steps" (an ordered process
    that can branch and join: a tree's shape, plus step types and
    automatic numbers, steps.ts) or "bracket" (a single-elimination
    tournament: fixed matches, winners move on, bracket.ts). See rules.ts. */
export const MAP_KINDS = ["connections", "tree", "steps", "bracket"] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/** Fixed swatches, mirrored as `--palette-*` in styles/tokens.css. */
export const PALETTE_COLORS = [
  "slate",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
] as const;
export type PaletteColor = (typeof PALETTE_COLORS)[number];

/** Kinds with a tree's shape: one start, every other box reached by an
    arrow, no loops, each box's next steps in order. A Steps map is a tree
    whose boxes are steps of a process (see steps.ts). */
export const hasTreeShape = (kind: MapKind): boolean => kind === "tree" || kind === "steps";

/** A step's type in a Steps map: how it goes on. "step" (one next step,
    the default and never stored), "yesno" (two branches, "Yes" / "No"),
    "choice" (one of several branches), "parallel" (every branch happens,
    then they join) or "end" (nothing comes after it). See steps.ts. */
export const STEP_TYPES = ["step", "yesno", "choice", "parallel", "end"] as const;
export type StepType = (typeof STEP_TYPES)[number];

/** Which way Tidy up lays a map out: "TB" top-down (a box above what it
    needs), "LR" left-right (a box to the left of what it needs). TreeKit's
    two directions and names. */
export const LAYOUT_DIRECTIONS = ["TB", "LR"] as const;
export type LayoutDirection = (typeof LAYOUT_DIRECTIONS)[number];

/** How long Tidy up makes the arrows: the pixels of bare arrow shown beside
    the widest label (see `arrowGap` in layout.ts), any whole number from
    `ARROW_LENGTH_RANGE.min` to `.max`. The presets are named points on that
    range; Medium is the length Tidy up used before there was a choice. */
export type ArrowLength = number;
export const ARROW_LENGTH_PRESETS = { short: 15, medium: 47, long: 103 } as const;
export type ArrowLengthPreset = keyof typeof ARROW_LENGTH_PRESETS;
export const ARROW_LENGTH_RANGE = { min: 0, max: 240 } as const;

/** How a map's arrows are drawn: "straight" (LinkKit's own: a straight
    line from box edge to box edge with an arrowhead, the default) or
    "elbow" (TreeKit's: right-angled lines from a box's far side to the
    near side of the boxes after it). See `arrows.ts`. */
export const ARROW_STYLES = ["straight", "elbow"] as const;
export type ArrowStyle = (typeof ARROW_STYLES)[number];

/** How a map's text looks, set apart from its arrow style: "linkkit" (the
    default: medium-weight box names, one-line arrow labels that end in
    "…") or "treekit" (TreeKit's: regular-weight names in wider boxes, a
    tree's start box as a bold heading, and taller arrow labels that wrap).
    Only CSS reads it (`[data-label-style]`); see BoxView and LinkEdgeView. */
export const LABEL_STYLES = ["linkkit", "treekit"] as const;
export type LabelStyle = (typeof LABEL_STYLES)[number];

/** The label an arrow gets when none is typed (or one is emptied), per
    kind. A connections arrow always says something ("needs"); a tree arrow
    has no label at first, and shows no pill. */
export const DEFAULT_LINK_LABELS: Readonly<Record<MapKind, string>> = {
  connections: "needs",
  tree: "",
  steps: "",
  bracket: "",
};

/** A tree box's verdict (TreeKit's): keep it, maybe, or cut it. Only a
    box's own status is stored; "looks cut" (under a cut box) is worked out
    (see `status.ts`). Shared with BoardKit's lists and cards once the apps
    share a store. */
export const NODE_STATUSES = ["keep", "maybe", "cut"] as const;
export type NodeStatus = (typeof NODE_STATUSES)[number];

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface MapNode {
  readonly id: NodeId;
  readonly name: string;
  /** The box's CENTRE on the page, in page pixels. Centre (not top-left)
      so a box stays put when renaming makes it wider or narrower. */
  readonly x: number;
  readonly y: number;
  /** `null` = the theme's default box style. */
  readonly color: PaletteColor | null;
  /** Trees only (`canSetStatus` in rules.ts): keep / maybe / cut, or
      `null` for none. Always `null` in a connections map. */
  readonly status: NodeStatus | null;
  /** Free multi-line text behind the name (TreeKit's notes), edited in
      the side panel. Absent = no notes: never stored empty, so saves from
      before notes existed read the same. Never drawn on the box itself,
      so it never changes the layout. */
  readonly notes?: string;
  /** Steps maps only: how the step goes on (`StepType`). Absent = a plain
      "step", so saves from before step types read the same. */
  readonly stepType?: Exclude<StepType, "step">;
  /** Bracket maps only: the match this box is (every box in a bracket is
      one). Absent on every other map. */
  readonly match?: Match;
  /** A web link the box holds (domain/url.ts: http or https only),
      opened from its link icon in a new tab. Absent = none. In a map
      linked to a board, a card's or list's box shares the item's link. */
  readonly url?: string;
}

/** A player in a bracket, stored once (`LinkMap.players`); match slots
    point to them, so a rename shows everywhere they have reached. */
export interface Player {
  readonly id: PlayerId;
  /** Empty = not typed yet: the slot shows a faint "—". */
  readonly name: string;
  /** Filled-in brackets only: how good the team is, 1 the best (any
      number, lower is better). `Match.home` reads it. */
  readonly seed?: number;
}

/** Who comes into one slot of a match, in a filled-in bracket: a team that
    starts there, or the winner or the loser of an earlier match. */
export type SlotFeed =
  | { readonly from: "team" }
  | { readonly from: "winner" | "loser"; readonly match: NodeId };

/** One match of a bracket (see bracket.ts). */
export interface Match {
  /** 1 = the first round (the left column); the last round is the final. */
  readonly round: number;
  /** Its place in the round, top to bottom, from 0. Matches 2k and 2k+1
      feed match k of the next round, into its top and bottom slot. */
  readonly index: number;
  /** The two players, top and bottom. Round 1: always a player (whose
      name may be empty). Later rounds: the winners of the two feeding
      matches, `null` until there is one. */
  readonly slots: readonly [PlayerId | null, PlayerId | null];
  /** One of `slots`, or `null`: not played yet. */
  readonly winner: PlayerId | null;
  /** Filled-in brackets only (`filledBracket.ts`), and then on every match:
      who comes into the top and bottom slot. Absent: the plain bracket's
      rule (`index` above; round 1's slots are teams). */
  readonly feeds?: readonly [SlotFeed, SlotFeed];
  /** Text shown while the mouse rests on the match (a two-legged tie's
      result over both games). Absent: none. */
  readonly hover?: string;
  /** Who plays at home, marked "HOME": the team with the better `seed`.
      Absent: nobody is marked. */
  readonly home?: "better-seed";
}

/** An arrow. In a connections map `from` needs `to` (A -> B reads "A
    needs B"); in a tree `from` leads to `to` (`from` is the earlier step). */
export interface Link {
  readonly id: LinkId;
  readonly from: NodeId;
  readonly to: NodeId;
  /** An emptied label goes back to the kind's default
      (`DEFAULT_LINK_LABELS`): "needs" in a connections map, none in a tree. */
  readonly label: string;
}

/** Each box's next steps in order, keyed by the box (see `domain/order.ts`).
    A box with no next steps has no entry. */
export type SiblingOrder = Readonly<Record<NodeId, readonly NodeId[]>>;

/** One whole map: everything that is saved and undone together. */
export interface LinkMap {
  readonly id: MapId;
  readonly name: string;
  readonly kind: MapKind;
  /** The page size the map was last tidied onto, in pixels. A record only:
      the canvas draws the page as the screen, or bigger where the boxes
      reach further (see domain/page.ts). */
  readonly page: Size;
  /** Which way Tidy up lays the map out. Saved with the map, and undoable:
      switching it re-tidies the boxes. */
  readonly direction: LayoutDirection;
  /** How long Tidy up makes the arrows. Saved and undoable like the
      direction: picking another re-tidies the boxes. */
  readonly arrowLength: ArrowLength;
  /** How the arrows are drawn. Saved with the map and undoable; it moves
      no box. Saves from before it existed read as "straight". */
  readonly arrowStyle: ArrowStyle;
  /** How the box names and arrow labels look. Saved with the map and
      undoable; it moves no box. Saves from before it existed read as
      "linkkit". */
  readonly labelStyle: LabelStyle;
  readonly nodes: Readonly<Record<NodeId, MapNode>>;
  readonly links: Readonly<Record<LinkId, Link>>;
  /** Trees only: each box's next steps in order, which Tidy up follows.
      Empty in a connections map (its order comes from Tidy up). */
  readonly order: SiblingOrder;
  /** Trees only: boxes that look cut are off the page (and out of Tidy
      up) instead of greyed out. LinkKit's own view of the map, never
      shared; saved and undoable, since it changes the layout. */
  readonly hideCut: boolean;
  /** Trees only: boxes whose branch is folded away (TreeKit's collapse).
      Kept here, outside the boxes, so it stays LinkKit's own view of the
      map when boxes are shared (as BoardKit keeps `collapsedLists` outside
      its lists). Saved and undoable, since it changes the layout. */
  readonly collapsed: readonly NodeId[];
  /** Deleted boxes waiting to be restored or erased, oldest first (see
      `domain/trash.ts`). Saved and undone with the map, like BoardKit's
      per-board trash. */
  readonly trash: readonly TrashEntry[];
  /** Linked trees only (shared store, bridge step 3): the BoardKit board
      this tree is shared with; its id is the start box's. While linked,
      the board holds the shared parts (names, statuses, which box leads to
      which, sibling order); the rest is LinkKit's own (`LinkedView` in
      bridge.ts). Absent on every other map. */
  readonly linkedBoard?: string;
  /** Box notes where two different texts met (owner's rule: never
      overwrite either): the box's `notes` is one (in a linked map, the
      card's pregame thots), this is the other (LinkKit's own), kept aside
      until the user picks in the notes panel. Absent: none. */
  readonly noteClashes?: Readonly<Record<NodeId, string>>;
  /** Linked maps only: LinkKit-only notes of boxes that are in BoardKit's
      trash just now (a deleted list), so they come back with the box.
      Absent: none. */
  readonly heldNotes?: Readonly<Record<NodeId, string>>;
  /** Linked maps only: card boxes' notes are the cards' pregame thots
      (notes plan B, v0.0.56). Absent on a linked map saved before: its
      card notes were LinkKit's own, and meet the pregame thots as a
      possible clash when it next opens. */
  readonly cardNotesShared?: true;
  /** Steps maps only: the step numbers are hidden. Saved and undoable; it
      moves no box (the numbers float on the boxes' corners). Absent:
      shown. */
  readonly hideNumbers?: true;
  /** Bracket maps only: every player, by id. Absent on every other map. */
  readonly players?: Readonly<Record<PlayerId, Player>>;
  /** Filled-in brackets only: each round's name, first round first ("" for
      the usual one). Absent: the usual names (`roundTitles`). */
  readonly roundNames?: readonly string[];
  /** On the gauntlet whiteboard: how far every box has been moved right
      and down, in all, so a box could go left of or above the page's
      corner there (`shiftMap`). The whiteboard keeps the map where it was
      on its page by it; saved and undone with the boxes. Absent: none. */
  readonly shift?: Point;
}

/** Where a deleted box sat among a box's next steps (trees only), so a
    restore puts it back in the same place. */
export interface TrashPlace {
  readonly parent: NodeId;
  readonly child: NodeId;
  readonly index: number;
}

/** One delete in the trash: the boxes it took, every arrow that touched
    them, and (trees) their places among next steps. Known by its first
    box's id (`trashEntryId` in trash.ts). */
export interface TrashEntry {
  readonly deletedAt: number;
  readonly nodes: readonly MapNode[];
  readonly links: readonly Link[];
  readonly places: readonly TrashPlace[];
}
