import { createContext, useContext } from "react";
import { create, useStore, type StoreApi } from "zustand";

import { mapsToRestore } from "../domain/backup";
import { clearedText, createBracket, EMPTY_SLOT_HINT, firstRoundSlots, pasteNames, pickWinner, renamePlayer, type BracketSize, type Slot } from "../domain/bracket";
import { exampleMap } from "../domain/example";
import * as history from "../domain/history";
import { createMapId, createNodeId } from "../domain/ids";
import {
  addLink,
  addNode,
  clampArrowLength,
  cleanName,
  oneLine,
  createMap,
  deleteLink,
  copyFragment,
  deleteNodes,
  duplicateMap,
  fragmentCenter,
  moveNode,
  moveNodes,
  pasteFragment,
  reconnectLink,
  relinkCheck,
  renameMap,
  renameNode,
  setArrowLength,
  setArrowStyle,
  setLabelStyle,
  setLinkLabel,
  setDirection,
  setNodeColor,
  setNodeNotes,
  setNodeUrl,
  resolveNoteClash,
  type ClashPick,
  setNodesColor,
  setNodesStatus,
  setHideCut,
  setHideNumbers,
  setCollapsed,
  type MapFragment,
  setPage,
  shiftMap,
} from "../domain/map";
import { sameShape } from "../domain/order";
import { parseOutline, pasteList, pasteOutline } from "../domain/outline";
import { besideSpot, defaultPageSize, nearestFreeSpot } from "../domain/page";
import {
  boxDeleteRefusal,
  canCollapse,
  canMove,
  canPaste,
  canSetStatus,
  linkDeleteRefusal,
  moveRefusalText,
  nextStepRefusal,
} from "../domain/rules";
import { shownMap } from "../domain/shown";
import {
  emptyTrash,
  forgetTrashEntry,
  mapTrashOverflow,
  restoreFromTrash,
  summarize,
  trashBoxes,
  trashEntryId,
  trashOverflow,
  withTrashedMap,
  withoutTrashedMap,
  type MapTrash,
  type TrashSummary,
} from "../domain/trash";
import {
  addBranch,
  addNext,
  addNextRefusal,
  nextUnnamedBranch,
  createSteps,
  deleteSteps,
  joinBranches,
  moveStep,
  moveStepRefusal,
  parallelJoins,
  stepTypeOf,
  trashSteps,
  type StepPreset,
  type StepSpot,
} from "../domain/steps";
import { addNextStep, branchesOf, createTree, moveToParent as moveUnder, startOf } from "../domain/tree";
import { arrowToMove, EMPTY_MEMORY, moveFrom, remember, type ArrowKey, type NavMemory } from "../domain/navigation";
import { followBoxName, numberedName } from "../domain/names";
import { forkBranch } from "../domain/fork";
import { UNTITLED_MAP } from "../domain/persistence";
import { copyName, removeMap, upsertMap, type Registry } from "../domain/registry";
import { ARROW_LENGTH_PRESETS, hasTreeShape, type StepType, type ArrowStyle, type LabelStyle, type LinkId, type LinkMap, type MapId, type NodeId, type NodeStatus, type PaletteColor, type PlayerId, type Point, type Size } from "../domain/types";
import { mergeMaps, shareUnchanged, type MergeConflict } from "../domain/merge";
import {
  boardLosses,
  boardProblems,
  boardRefusal,
  linkableBoards,
  linkedProblem,
  mapFromBoard,
  withHeldNotes,
  linkTree,
  problemText,
  treeToBoard,
  unlinked,
  withStartName,
  type BoardChoice,
  type BoardErased,
} from "../domain/bridge";
import { embedded, setEmbedStatus } from "./embed";
import { useHint } from "./hint";
import { useLinkHold } from "./linkHold";
import { boardExists, boardIdOfKey, hasBoardList, isBoardListKey, listBoards, loadBoard } from "./persistBoard";
import { useMissingMaps } from "./missingMaps";
import { useSyncNotice } from "./syncNotice";
import {
  boardLinks,
  deleteStoredMap,
  loadActiveMapId,
  loadMap,
  loadMapTrash,
  loadRegistry,
  loadStarterId,
  saveActiveMapId,
  saveMap,
  saveMapTrash,
  saveStarterId,
  allowMapWrites,
  catchUpMap,
  forgetMapDeletedElsewhere,
  isListKey,
  linkStoredMap,
  mapIdOfKey,
  onMapMerged,
  takeUnplaced,
  unlistStoredMap,
} from "./persistMap";
import { cancelSave, flushSave } from "./saveQueue";

/** What is open for typing: a box's name or an arrow's label. */
export type Editing =
  | { readonly kind: "box"; readonly id: NodeId }
  | { readonly kind: "link"; readonly id: LinkId }
  /** A bracket: a first-round player's name. */
  | { readonly kind: "player"; readonly id: PlayerId };

/** An arrow being dragged out of a box's dot, not yet dropped. */
export interface Connecting {
  readonly from: NodeId;
  /** The pointer, in page pixels. */
  readonly at: Point;
  /** The box under the pointer, if the rules allow an arrow to it. */
  readonly target: NodeId | null;
  /** A box under the pointer the rules refuse, and why in words. */
  readonly refused?: { readonly box: NodeId; readonly text: string } | null;
}

/** A tree box being dragged over a place it could move to: another box (it
    would become that box's last next step) or a gap between siblings. */
export interface Dropping {
  readonly box: NodeId;
  /** The pointer, in page pixels: the chip follows it. */
  readonly at: Point;
  /** The box it would become a next step of. */
  readonly parent: NodeId;
  /** The sibling it would go just before; `null`: last. */
  readonly before: NodeId | null;
  /** Aiming at a gap: the bar drawn there. `null` when over a box. */
  readonly bar: { readonly from: Point; readonly to: Point } | null;
  /** Why letting go here would move nothing, in words; `null` if it may. */
  readonly refusal: string | null;
  /** Over the box it is already under: letting go puts it back where it
      was (the chip says so), rather than leaving it on top of its parent. */
  readonly already?: boolean;
  /** Steps: the step goes just before or after `parent` (the step it is
      over), rather than under it. */
  readonly step?: StepSpot;
}

/** One end of an arrow being dragged to another box, not yet let go. */
export interface Relinking {
  readonly link: LinkId;
  /** Which end: "from" (where the arrow leaves) or "to" (its head). */
  readonly end: "from" | "to";
  /** The pointer, in page pixels. */
  readonly at: Point;
  /** The box under the pointer, if letting go there would do something. */
  readonly target: NodeId | null;
  /** A box under the pointer that refuses it, and why in words. */
  readonly refused: { readonly box: NodeId; readonly text: string } | null;
}

/** A delete waiting on the "trash is full" warning: what it would erase
    for good to make room, and the delete itself. `board`: a linked map's
    edit (a delete, or an undo or redo that takes boxes away) into its
    BoardKit board's full trash. */
export type TrashWarning =
  | { readonly kind: "boxes" | "map"; readonly erased: TrashSummary; readonly run: () => void }
  | {
      readonly kind: "board";
      readonly action: "delete" | "undo" | "redo";
      readonly erased: readonly BoardErased[];
      readonly run: () => void;
    };

/** The map's settings Tidy up follows: which way, and how long the arrows. */
export type TidySettings = Pick<LinkMap, "direction" | "arrowLength">;

/** A press of "Tidy up" (or of the Top-down / Left-right switch or an
    arrow length, which tidy with the new setting). */
export interface TidyRequest extends TidySettings {
  /** Counts presses: the canvas tidies when it changes. */
  readonly count: number;
  /** Set while the arrow length is being dragged or scrolled: every tidy
      of one gesture joins one undo step, and the boxes follow at once
      instead of gliding (a glide would lag behind the hand). */
  readonly gesture: string | null;
}

/**
 * The open map: the single source of truth. React Flow only draws what is
 * here; components read from it and call its actions, never edit a copy.
 *
 * Every edit goes through a pure function from `domain/map.ts`, which
 * returns the same map object when nothing changed (so nothing re-renders
 * and nothing is saved), and then through `commit`, which records it for
 * undo in the same `set`: no edit can forget to be undoable.
 *
 * `selected`, `editing` and `connecting` live here too, so any component
 * can read them, but they are view state: never saved, never undone, and a
 * reload starts without them. So is the undo history: it lasts the session,
 * one history per map (switching away and back keeps it, as in TreeKit).
 */
export interface MapState {
  readonly map: LinkMap;
  /** The map's boxes have never been placed (the example, on a first visit):
      the canvas measures them, tidies once, then calls `placeAll`. */
  readonly needsTidy: boolean;
  /** The box whose needs / breaks are highlighted, or `null`. Always `null`
      while a group is picked (several highlights at once would be noise). */
  readonly selected: NodeId | null;
  /** The bracket match under the mouse, or `null`: its path lights up while
      the mouse is on it (see `selectFocus`). Never saved, never undone. */
  readonly hovered: NodeId | null;
  /** The hovered match's player row under the mouse, or `null` (its edge):
      only that player's path lights. */
  readonly hoveredSlot: Slot | null;
  /** Two or more boxes picked together (the marquee, Shift+click, Ctrl+A,
      a paste), or empty. A group of one is just `selected`. See
      `selectionOf`. */
  readonly group: readonly NodeId[];
  /** What Copy (or Cut) took, and how many times it has been pasted since,
      so each paste lands a step further along. Lasts the session and works
      across maps; never saved. */
  readonly clipboard: { readonly fragment: MapFragment; readonly pastes: number } | null;
  readonly editing: Editing | null;
  /** A map without tree rules: the box being named was just added from
      `parent` (its "+", or an arrow let go on bare paper), so Enter on its
      name goes on to another new box from the same parent (`enterOnBox`).
      Gone the moment typing ends any other way. */
  readonly chain: { readonly box: NodeId; readonly parent: NodeId } | null;
  readonly connecting: Connecting | null;
  readonly dropping: Dropping | null;
  /** The arrow picked by clicking its line (its ends then show handles to
      drag), or `null`. Picking a box lets it go, and the other way round. */
  readonly selectedLink: LinkId | null;
  readonly relinking: Relinking | null;
  /** Bumped by the "Tidy up" button. The canvas, which knows every box's
      measured size, watches it, tidies and glides the boxes there. */
  readonly tidyRequest: TidyRequest;
  readonly history: history.History;
  /** Which edit the latest undo step belongs to (a drag, a new box being
      named), so the next edit with the same key joins that step instead of
      making its own. `null`: the next edit is a step of its own. */
  readonly stepKey: string | null;
  /** Bumped when a tree has grown (a next step, a second parent, a new
      step's name typed, an arrow label typed or changed):
      the canvas re-tidies the tree once every box is
      measured, and the boxes glide to make room. That tidy joins the latest
      undo step, so adding a step and making room for it undo together. */
  readonly settleRequest: number;
  /** Boxes just pasted as an outline into a map without tree rules: the
      canvas lays out only them, as a small block in free space beside
      `anchor` (the box pasted into), moving nothing else; joined to the
      paste's undo step. A new object for each paste. `anchor` null (a
      list pasted with no box picked): in free space on the part of the
      page that shows. */
  readonly placeRequest: { readonly ids: readonly NodeId[]; readonly anchor: NodeId | null } | null;
  /** Tree boxes whose delete takes other boxes with them, waiting for the
      user to confirm (`count` boxes in all). */
  readonly confirmingDelete: { readonly ids: readonly NodeId[]; readonly count: number } | null;
  /** A name that opens for typing once the first tidy has shown the map
      (a new tree's start, a new bracket's first player: a hidden field
      could not take focus). */
  readonly editAfterTidy: Editing | null;
  /** A tree box just renamed, waiting for its new size to be measured so
      the tree can re-tidy round it (joined to the rename's undo step).
      `map` is the map the rename made: any edit since (a drag, Tab, ...)
      calls the re-tidy off, as an arrow-key move does, so it never undoes
      what came after (v0.0.60's rule). See `takeRenameSettle`. */
  readonly renameSettle: { readonly id: NodeId; readonly map: LinkMap } | null;
  /** Asks the canvas to glide boxes from these places to where they are
      now (a tree box let go where it can't go, gliding home). */
  readonly glideRequest: { readonly from: ReadonlyMap<NodeId, Point>; readonly count: number } | null;
  /** Every saved map (ids and names, oldest first): the switcher's list. */
  readonly maps: Registry;
  /** The example a first-ever visit opened, until it is first changed
      (see `loadStarterId`). Alone in the list, it means LinkKit is empty. */
  readonly starter: MapId | null;
  /** The undo histories of the other maps opened this session, parked
      while another map is open. */
  readonly histories: Readonly<Record<MapId, history.History>>;
  /** Deleted maps, oldest first, until restored or erased. */
  readonly trashedMaps: MapTrash;
  /** A delete that would push the oldest thing out of a full trash,
      waiting for the user's yes (BoardKit's warning). */
  readonly trashWarning: TrashWarning | null;
  /** The notes panel is open on the selected box (TreeKit's). It follows
      the selection, and closes when no single box is selected. */
  readonly notesOpen: boolean;

  /** Puts every box where Tidy up (or Align) said, and records the page
      size and settings Tidy up used, in one change. Changes with the same
      `gesture` are one undo step. */
  placeAll(positions: ReadonlyMap<NodeId, Point>, page?: Size, settings?: TidySettings, gesture?: string | null): void;
  /** Selects a box (`null` clears the selection), ending any group. */
  select(id: NodeId | null): void;
  /** The mouse entered (`id`) or left (`null`) a bracket match, or one of
      its player rows (`slot`). */
  hover(id: NodeId | null, slot?: Slot | null): void;
  /** An arrow key in a tree: up to a parent, down to a next step, along
      the row (`domain/navigation.ts`). With nothing selected, the start. */
  moveSelection(key: ArrowKey): void;
  /** Selects several boxes (one is a plain `select`, none clears). */
  selectGroup(ids: readonly NodeId[]): void;
  /** Shift+click: adds a box to the selection, or takes it out. */
  toggleSelected(id: NodeId): void;
  selectAll(): void;
  /** Asks the canvas to tidy the map up (see `tidyRequest`), in the
      map's own settings unless others are given: switching direction or
      arrow length is a tidy with the new one, saved as one change with it.
      `gesture`: see `TidyRequest`. */
  requestTidy(change?: Partial<TidySettings>, gesture?: string): void;
  undo(): void;
  redo(): void;

  /** Adds a nameless box with its centre at `at` and opens its name for
      typing. */
  addBox(at: Point): NodeId;
  /** An empty name leaves the box blank, except a linked map's start
      (the board's name). */
  renameBox(id: NodeId, name: string): void;
  /** The renamed box's new size is in: whether the tree should re-tidy now
      (nothing else changed since the rename). Clears the wait either way. */
  takeRenameSettle(): boolean;
  /** A tree box (or group) let go somewhere it can't go, or on bare paper:
      the drag `gesture` is taken back, leaving no undo step, and the boxes
      glide home (TreeKit's: no box floats free of a tree's layout). */
  cancelDrag(gesture: string): void;
  /** Several lines pasted while typing box `id`'s name (`before` and
      `after` are the typed text either side of the paste): the first line
      goes into the name, each other line becomes a new box, placed by its
      indentation (`domain/outline.ts`). A tree re-tidies; any other map
      gets the new boxes as a block beside the box (`placeRequest`). Typing ends.
      One undo step (joined to the box's own "add" step when it is new). */
  pasteOutline(id: NodeId, text: string, before: string, after: string): void;
  /** Moves a box. Moves with the same `gesture` (one drag) are one undo
      step. */
  moveBox(id: NodeId, to: Point, gesture?: string): void;
  /** Moves boxes back onto the page after a change made them stick out (a
      longer name). Part of that change, so it joins the latest undo step.
      `shift`: everything moves by it first (`shiftMap`, on the whiteboard). */
  nudgeBoxes(positions: ReadonlyMap<NodeId, Point>, shift?: Point): void;
  /** Re-places a saved bracket as it opens, so a change to how brackets
      are laid out (their headings' room, say) reaches maps saved before
      it. Not an undo step: its matches can't be moved by hand, so the
      layout is all their positions are. */
  refitBracket(positions: ReadonlyMap<NodeId, Point>, page: Size): void;
  /** `null` clears the colour. */
  setBoxColor(id: NodeId, color: PaletteColor | null): void;
  /** Replaces a box's notes as they are typed. One stretch of typing in
      one box's notes (until the panel closes or shows another box) is one
      undo step. */
  setBoxNotes(id: NodeId, notes: string): void;
  /** Sets (`undefined`: removes) a box's link, already checked
      (domain/url.ts). One undo step. */
  setBoxUrl(id: NodeId, url: string | undefined): void;
  /** Settles a note clash (`noteClashes`): keep the note as it is
      (BoardKit's), take the one kept aside (LinkKit's), or both joined.
      One undo step. */
  resolveNoteClash(id: NodeId, pick: ClashPick): void;
  /** Opens the notes panel on this box, selecting it. */
  openNotes(id: NodeId): void;
  closeNotes(): void;
  /** Deletes a box and every arrow touching it, into the trash. In a tree, also every box
      only reachable through it (asking first, through `confirmingDelete`,
      when that is more than the box itself); the start is never deleted. */
  deleteBox(id: NodeId): void;
  /** Several boxes at once, as one undo step (a tree asks first in the
      same way when more than these would go). */
  deleteBoxes(ids: readonly NodeId[]): void;
  /** Moves several boxes; moves with the same `gesture` are one step. */
  moveBoxes(positions: ReadonlyMap<NodeId, Point>, gesture?: string): void;
  /** On the whiteboard: moves boxes as `moveBoxes` does, and sets the
      map's whiteboard shift (`LinkMap.shift`) to `shift` (the drag that
      took a box left of or above the page's corner moved the rest). */
  placeBoxes(positions: ReadonlyMap<NodeId, Point>, shift: Point, gesture?: string): void;
  /** On the whiteboard: a new box at `at` (or the nearest spot that
      overlaps no box), ready for its name, as `addBox`. Left of or above
      the page's corner, everything moves right and down first
      (`shiftMap`). One undo step. */
  addBoxNear(at: Point, sizes: ReadonlyMap<NodeId, Size>, place: WhiteboardPlace): NodeId;
  setBoxesColor(ids: readonly NodeId[], color: PaletteColor | null): void;
  /** Keep / maybe / cut (`null` clears it) on every box that may have one
      (`canSetStatus`), as one undo step. */
  setBoxesStatus(ids: readonly NodeId[], status: NodeStatus | null): void;
  /** The X key: cuts the boxes, or uncuts them when all are cut already. */
  toggleCut(ids: readonly NodeId[]): void;
  /** Takes boxes that look cut off the page (and out of Tidy up), or
      brings them back. Undoable; the tree re-tidies around what shows. */
  setHideCut(hideCut: boolean): void;
  /** Straight arrows or TreeKit's elbows. Undoable; moves no box. */
  setArrowStyle(style: ArrowStyle): void;
  /** LinkKit's labels or TreeKit's. Undoable; moves no box. */
  setLabelStyle(style: LabelStyle): void;
  /** Folds the boxes' branches away, or opens them when all are folded
      (TreeKit's collapse). Undoable; the tree re-tidies around what shows. */
  toggleCollapsed(ids: readonly NodeId[]): void;
  /** Copies boxes and the arrows between them to the clipboard. Only where
      the rules allow pasting (`canPaste`): not in a tree. */
  copyBoxes(ids: readonly NodeId[]): void;
  /** Copies, then deletes. */
  cutBoxes(ids: readonly NodeId[]): void;
  /** Pastes the clipboard: centred on `at`, or a step down-right of where
      it was copied from (further with each paste). The pasted boxes end up
      selected, ready to drag. */
  paste(at?: Point): void;
  /** Copies boxes straight in again, a step down-right, without touching
      the clipboard; the copies end up selected. */
  duplicateBoxes(ids: readonly NodeId[]): void;
  confirmDelete(): void;
  cancelDelete(): void;
  /** Runs the delete the "trash is full" warning held back, erasing the
      oldest to make room. */
  confirmTrashWarning(): void;
  cancelTrashWarning(): void;
  /** Puts a deleted box (or branch, or group) back, as one undo step; the
      boxes put back end up selected. */
  restoreBoxes(entryId: NodeId): void;
  /** Erases one trash entry for good (undoable, as in BoardKit). */
  forgetBoxes(entryId: NodeId): void;
  /** Erases the open map's trash (undoable) and every deleted map (not). */
  emptyTrash(): void;
  /** Puts a deleted map back in the list (as the newest) and opens it. */
  restoreMap(id: MapId): void;
  /** Erases a deleted map for good. */
  eraseMap(id: MapId): void;
  /** Tree: adds a next step after `from` (at `at`, or just after it),
      opens its name for typing and re-tidies the tree. Steps: a plain step
      after `from` (`addStep`), or a new branch on a Choice or Parallel.
      A map without tree rules: a new box with an arrow from `from`, at
      `at`, or just after `from` the way the map grows (the tree's
      offset), stepped aside while that spot is taken (`room`); its name
      opens for typing, and box and arrow are one undo step. */
  addNextStep(from: NodeId, at?: Point, room?: BoxRoom): NodeId | null;
  /** Steps, the "Add next" menu: a `type` step after `from` (a split
      makes `from` the question, with its branches; `domain/steps.ts`).
      The first new step opens for typing; the map re-tidies. Refused with
      a hint when it can't go on that way. */
  addStep(from: NodeId, type: StepType): NodeId | null;
  /** Steps: one more branch on a Choice or Parallel, opened for typing. */
  addStepBranch(at: NodeId): NodeId | null;
  /** Steps, "Join here" on an open end of a Parallel's branch: every open
      end of that Parallel leads on to where its branches meet (a new step,
      opened for typing, or the join they already have). Returns the join. */
  joinHere(at: NodeId): NodeId | null;
  /** Steps: hides the step numbers, or shows them. Undoable; moves no box. */
  setHideNumbers(hide: boolean): void;

  /** Bracket: a first-round player's name (every slot they reached shows
      it). One undo step. */
  renamePlayer(id: PlayerId, name: string): void;
  /** Bracket: several lines pasted into a first-round slot fill it and the
      slots below, one name each, as one undo step; names left over past the
      last slot are said in a message. */
  pastePlayers(from: PlayerId, text: string): { readonly filled: number; readonly ignored: number };
  /** Bracket: typing moves on to the first-round slot below (`1`: Enter,
      Tab) or above (`-1`: Shift+Tab); past either end, typing stops. */
  editNextPlayer(from: PlayerId, step: 1 | -1): void;
  /** Bracket: a click on a player's row (`slot` of `match`): marks them the
      winner, or clears or switches the result, as one undo step with every
      later result it cleared (said in a message with Undo). Refused, with a
      hint, while a slot of the match is empty (`null`). Returns the undo
      step's key, for `takeBackPick`. */
  pickWinner(match: NodeId, slot: Slot): string | null;
  /** Takes back a result just picked (`key` from `pickWinner`), leaving no
      undo step: the first click of a double-click on a name, which renames
      it instead. Nothing if anything was done since. */
  takeBackPick(key: string): void;

  /** Draws an arrow (`from` needs, or in a tree leads to, `to`) if the
      map's rules allow it. */
  connect(from: NodeId, to: NodeId): boolean;
  setConnecting(connecting: Connecting | null): void;
  setDropping(dropping: Dropping | null): void;
  /** Makes a tree box (with its branch) a next step of `parent`, just
      before `before` (`null`: last), opening `parent` if it is collapsed;
      the tree re-tidies. `gesture` joins the drag's own undo step, so the
      drag, the move and the tidy undo together. Refused, saying why, when
      the rules say no. */
  moveToParent(id: NodeId, parent: NodeId, before: NodeId | null, gesture?: string): void;
  /** Steps: drags step `id` to `spot` (just before or after another step;
      `domain/steps.ts`), renumbering at once; the map re-tidies. `gesture`
      as for `moveToParent`. Refused, saying why at `at`, when it can't go
      there. */
  moveStep(id: NodeId, spot: StepSpot, at: Point, gesture?: string): void;
  /** An emptied label goes back to the kind's default. */
  setLinkLabel(id: LinkId, label: string): void;
  /** Only where the rules allow it (never a tree box's only way in); when
      refused, a hint says why at `at` (the arrow's middle if not given). */
  deleteLink(id: LinkId, at?: Point): void;
  /** Picks an arrow (`null` lets it go), letting go of any picked box. */
  selectLink(id: LinkId | null): void;
  setRelinking(relinking: Relinking | null): void;
  /** One end of arrow `id` let go on `box`. A connections map moves that
      end there (the arrow keeps its id and label). In a tree either end
      means the same: the box the arrow leads to moves under `box`, with
      its branch (the one-parent rule holds). Refused with a hint at `at`
      when the rules say no. One undo step. */
  reconnect(id: LinkId, end: "from" | "to", box: NodeId, at: Point): void;

  /* Several maps. Each one finishes typing and writes the pending save
     first, so the outgoing map's last edits are kept before anything else
     happens. */
  /** Starts a blank map and opens it. */
  newMap(): void;
  /** Copies the open map ("Name (copy)") and opens the copy. */
  duplicateMap(): void;
  /** "Fork into a new map": box `id` and everything after it, copied
      into a new map (never linked) that opens, tidied; the open map is
      left as it is (`domain/fork.ts`). */
  forkBranch(id: NodeId): void;
  /** Saves maps made elsewhere (a Mermaid import: fresh ids) as new maps,
      and opens the first, tidied once measured. The open map is never
      touched. The others should come already placed. */
  importMaps(maps: readonly LinkMap[]): void;
  /** Starts a blank tree (only its start box, its name open for typing). */
  newTree(): void;
  /** Starts a new Steps map from a preset; a blank one opens its first
      step's name for typing. */
  newSteps(preset?: StepPreset): void;
  /** Starts a new bracket for `size` players; once shown, its first slot
      opens for typing. */
  newBracket(size: BracketSize): void;
  /** Bracket: `next` (this map, made from a list again: `fillBracket`)
      takes the open bracket's place, as one undo step. */
  replaceBracket(next: LinkMap): void;
  /** Opens `map` (made from a template: fresh ids, boxes not yet placed)
      as a new map, tidied once measured. */
  newFromTemplate(map: LinkMap): void;
  switchMap(id: MapId): void;
  /** Renames the open map. Not an undo step: undo is about the map's
      content, and the name is right there to click and change back. An
      empty name is ignored. */
  renameMap(name: string): void;
  /** Moves a map to the trash (asking first only when that would erase the
      oldest deleted map). The last map can't be deleted. */
  deleteMap(id: MapId): void;
  /**
   * Adds the maps from a backup that aren't here yet (matched by id: one
   * already here is never overwritten). An untouched starter example is
   * taken away, and the newest restored map opens.
   */
  restoreMaps(maps: readonly LinkMap[]): { readonly added: number; readonly alreadyHere: number };
  /**
   * "Link to BoardKit": the open tree becomes a new board in BoardKit, shared
   * from now on (see `linkPreview` for what the user is asked first). Its
   * own trash moves into the board's and its undo history is cleared. Returns whether it
   * was linked; a tree that doesn't fit, or a failed write, changes nothing
   * (a failed write says so).
   */
  linkToBoard(): boolean;
  /** "Unlink from BoardKit": the open linked tree becomes an ordinary tree
      with its own copy; the board stays in BoardKit as an ordinary board.
      Its undo history is cleared. */
  unlinkFromBoard(): void;
  /**
   * "Map from a BoardKit board…": a new map, linked from the start to
   * board `boardId`, opened and tidied. Nothing is written in BoardKit.
   * Refused (with a note saying why) when the board can't be picked any
   * more (`boardChoices`). Returns whether the map was made.
   */
  openBoardAsMap(boardId: string): boolean;

  /** Enter on a box's name: keeps `name`, then goes on where there is
      more to type. A box just added from another in a map without tree
      rules (`chain`): another new box from the same parent, beside the
      last, its name open; left blank instead, the chain stops and that
      blank box goes (as Esc), and no other box is touched. A flowchart:
      the next branch of the same split that has no name yet opens (and is
      selected); after the last one typing ends. */
  enterOnBox(id: NodeId, name: string, room?: BoxRoom): void;
  /** A list of lines pasted with no name open: each line a new box, under
      box `under` (its name stays), or standing on their own when there is
      none (a map without tree rules only). One undo step; a tree
      re-tidies, any other map gets the new boxes as a block in free space
      (`placeRequest`), picked. Returns how many boxes were added (0: this
      map takes no list there, see `pasteList` in domain/outline.ts). */
  pasteList(text: string, under: NodeId | null): number;
  startEditing(editing: Editing): void;
  /** Ends typing. A box may stay blank (it shows a faint "Untitled").
      `cancelled` (Esc) on a box just added and still blank takes the add
      back, as if it had never been added (the prototype's Escape). */
  stopEditing(cancelled?: boolean): void;
}

/** What the store must be told to place a new box clear of the others
    (only the canvas knows how big boxes are drawn): every box's size, a
    typical new box's, how far it steps aside at a time, and the clear
    space kept round other boxes and the page's left and top edges.
    `whiteboard`: past those edges everything else moves right and down
    instead (`shiftMap`), as a box dragged there does. */
export interface BoxRoom {
  readonly sizes: ReadonlyMap<NodeId, Size>;
  readonly size: Size;
  readonly edge: number;
  readonly step: number;
  readonly clearance: number;
  readonly whiteboard?: boolean;
}

/** `BoxRoom` when nothing is drawn to measure (a test): a one-line box. */
const UNMEASURED_ROOM: BoxRoom = { sizes: new Map(), size: { width: 120, height: 40 }, edge: 14, step: 24, clearance: 16 };

/**
 * A new map's recorded page size (see `LinkMap.page`) until its first Tidy
 * up: about the window's size (the prototype's numbers). The canvas draws
 * the page from the screen, not from this.
 */
const NEW_PAGE = { minWidth: 360, maxWidth: 980, viewportGutter: 48, height: 560 };

export function newPageSize(): Size {
  return defaultPageSize(typeof window === "undefined" ? NEW_PAGE.maxWidth : window.innerWidth, NEW_PAGE);
}

/** Loads the newest map in `maps` that can be read. One that can't leaves
    the list (`loadMap` has already copied it aside). */
function loadNewest(maps: Registry): { map: LinkMap | null; maps: Registry } {
  let left = maps;
  while (left.length > 0) {
    const id = left[left.length - 1].id;
    const map = loadMap(id, newPageSize());
    if (map) return { map, maps: left };
    deleteStoredMap(id);
    left = removeMap(left, id);
  }
  return { map: null, maps: left };
}

/**
 * Every map, oldest first, for "Export all maps": the open one as it is on
 * screen (its pending save is written first), the others as saved. An
 * example still waiting for its first tidy is left out (its boxes are all
 * on one spot), and so is a map that can no longer be read.
 */
export function mapsForExport(): LinkMap[] {
  flushSave();
  const s = useMapStore.getState();
  const maps: LinkMap[] = [];
  for (const { id } of s.maps) {
    const map = id === s.map.id ? (s.needsTidy ? null : s.map) : loadMap(id, newPageSize());
    if (map) maps.push(map);
  }
  return maps;
}

/** The map that was open last (else the newest saved one), or the example
    if there is none. */
function initialState(): Pick<MapState, "map" | "needsTidy" | "maps" | "starter" | "trashedMaps"> {
  const embed = embedded();
  if (embed) return embeddedState(embed.id as MapId);
  // Maps the list names but storage lost are reported, not just dropped.
  const registry = loadRegistry((missing) => useMissingMaps.getState().setMissing(missing.map((m) => m.name)));
  const id = loadActiveMapId();
  const active = id !== null && registry.some((m) => m.id === id) ? loadMap(id, newPageSize()) : null;
  const { map: saved, maps } = active ? { map: active, maps: registry } : loadNewest(registry);
  const map = saved ?? exampleMap(newPageSize());
  // Nothing saved: this example is the starter, and LinkKit is empty.
  const remembered = loadStarterId();
  const starter = saved === null ? map.id : remembered !== null && maps.some((m) => m.id === remembered) ? remembered : null;
  if (starter !== remembered) saveStarterId(starter);
  return {
    map,
    // A linked tree with boxes made in BoardKit tidies them in first.
    needsTidy: saved === null || takeUnplaced(map.id),
    maps: upsertMap(maps, { id: map.id, name: map.name }),
    starter,
    trashedMaps: loadMapTrash(),
  };
}

/**
 * A frame on the gauntlet canvas: the one map its address names, and
 * nothing written while opening (not the map list, not the starter, not the
 * map open last). A map that isn't there (or is in the trash) opens nothing:
 * the frame says so, and the example below is only a placeholder that is
 * never shown or saved (it waits for a tidy that never runs).
 */
function embeddedState(id: MapId): Pick<MapState, "map" | "needsTidy" | "maps" | "starter" | "trashedMaps"> {
  const maps = loadRegistry();
  const trashedMaps = loadMapTrash();
  const map = maps.some((m) => m.id === id) ? loadMap(id, newPageSize()) : null;
  if (!map) {
    setEmbedStatus("missing");
    return { map: exampleMap(newPageSize()), needsTidy: true, maps, starter: null, trashedMaps };
  }
  const starter = loadStarterId() === map.id ? map.id : null;
  return { map, needsTidy: takeUnplaced(map.id), maps, starter, trashedMaps };
}

/** Any change to the starter example makes it the user's own map. */
function touchStarter(s: MapState): Partial<MapState> {
  if (s.starter === null || s.starter !== s.map.id) return {};
  saveStarterId(null);
  return { starter: null };
}

/**
 * The store fields that change when a different map goes on screen. The
 * outgoing map's undo history is parked in `histories` (unless that map
 * was just deleted), and the incoming one's picked back up. Selection,
 * typing and a half-drawn arrow never carry across maps.
 */
function open(s: MapState, map: LinkMap, maps: Registry, needsTidy = takeUnplaced(map.id)): Partial<MapState> {
  // An example still waiting for its first tidy becomes "the map open
  // last" only once it is tidied and saved: see autoSave.ts.
  if (!needsTidy) saveActiveMapId(map.id);
  const { [map.id]: incoming, ...others } = s.histories;
  return {
    map,
    maps,
    needsTidy,
    history: incoming ?? history.EMPTY_HISTORY,
    histories: maps.some((m) => m.id === s.map.id) ? { ...others, [s.map.id]: s.history } : others,
    stepKey: null,
    selected: null,
    hovered: null,
    hoveredSlot: null,
    group: [],
    editing: null,
    connecting: null,
    dropping: null,
    selectedLink: null,
    relinking: null,
    confirmingDelete: null,
    editAfterTidy: null,
    renameSettle: null,
    placeRequest: null,
    notesOpen: false,
  };
}

/** Saves a new map right away, so it is listed even before its first edit. */
function createStored(map: LinkMap, maps: Registry): Registry {
  saveMap(map);
  return upsertMap(maps, { id: map.id, name: map.name });
}

/** "Untitled map", or "Untitled map 2", ... when that is taken (U11). */
const untitledName = (maps: Registry) => numberedName(UNTITLED_MAP, maps.map((m) => m.name));
const blankMap = (maps: Registry): LinkMap => createMap(createMapId(), untitledName(maps), newPageSize());


/** The selection as `selected` and `group`: two or more boxes are a
    group, one is just selected. */
function selecting(ids: readonly NodeId[]): Pick<MapState, "selected" | "group" | "selectedLink"> {
  const boxes = ids.length > 1 ? { selected: null, group: ids } : { selected: ids[0] ?? null, group: [] };
  return { ...boxes, selectedLink: null };
}

/** Every selected box: the group, else the one selected box, else none. */
export function selectionOf(s: Pick<MapState, "selected" | "group">): readonly NodeId[] {
  return s.group.length > 0 ? s.group : s.selected ? [s.selected] : [];
}

/** Drops view state that points at something no longer on the map, or
    no longer shown on it (a cut box with "hide cut" on). */
function forget(s: MapState, map: LinkMap): Pick<MapState, "map" | "selected" | "group" | "editing" | "selectedLink"> {
  const shown = shownMap(map);
  const gone = (e: Editing | null) =>
    e !== null && !(e.kind === "box" ? shown.nodes[e.id] : e.kind === "link" ? shown.links[e.id] : shown.players?.[e.id]);
  const kept = selectionOf(s).filter((id) => shown.nodes[id]);
  // A group that lost boxes stays a group only while two are left.
  const selection = kept.length === selectionOf(s).length ? { selected: s.selected, group: s.group } : selecting(kept);
  const selectedLink = s.selectedLink && shown.links[s.selectedLink] ? s.selectedLink : null;
  return { map, ...selection, selectedLink, editing: gone(s.editing) ? null : s.editing };
}

/** A tree has no copy and paste: a pasted box would arrive with no way in. */
const PASTE_REFUSAL = "With tree rules on, copy and paste are off: a pasted box would have no parent. Drag a box to move it.";
const STATUS_REFUSAL = (map: LinkMap, id: NodeId) =>
  `“${oneLine(map.nodes[id]?.name ?? "") || "Untitled"}” is this board in BoardKit, and a board has no keep / maybe / cut.`;

/** Where a hint about box `id` (or arrow) shows when the action came from
    the keyboard: its centre, or the arrow's middle. */
const boxSpot = (map: LinkMap, id: NodeId): Point => map.nodes[id] ?? { x: 0, y: 0 };
function linkSpot(map: LinkMap, id: LinkId): Point {
  const link = map.links[id];
  const from = link && map.nodes[link.from];
  const to = link && map.nodes[link.to];
  return from && to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : { x: 0, y: 0 };
}

/**
 * One undoable edit: the new map plus its undo step, and anything selected
 * or open that the edit deleted is let go. An edit with the same `key` as
 * the latest step joins it (see `stepKey`).
 */
function commit(s: MapState, edited: LinkMap, key: string | null = null): Partial<MapState> {
  if (edited === s.map || refused(s, edited)) return {};
  // A linked tree's name is its start box's: renaming one renames both.
  // Any other map follows its start (or first) box until named by hand. A
  // deleted list's LinkKit-only note waits with it in BoardKit's trash.
  const next = followBoxName(s.map, withStartName(withHeldNotes(s.map, edited)));
  const join = key !== null && key === s.stepKey;
  return {
    ...forget(s, next),
    ...touchStarter(s),
    ...(next.name !== s.map.name ? { maps: upsertMap(s.maps, { id: next.id, name: next.name }) } : {}),
    history: join ? history.amendLast(s.history, s.map, next) : history.record(s.history, s.map, next),
    stepKey: key,
  };
}

/**
 * Whether a linked tree refuses an edit: every edit while its board can't
 * be written (`useLinkHold`, the banner says why), and one that breaks a
 * board's shape, saying why (a step under a card, a second way in).
 */
function refused(s: MapState, next: LinkMap): boolean {
  if (useLinkHold.getState().held[s.map.id]) return true;
  const problem = linkedProblem(next);
  if (problem) useSyncNotice.getState().say(`Not in a map shared with BoardKit: ${problem}`);
  return problem !== null;
}

/**
 * `commit`, plus a re-tidy when boxes came onto or left the page ("hide
 * cut" turned on or off, a box cut or uncut while it is on, a branch
 * collapsed or expanded): the tree
 * closes the gap or makes room, in the same undo step (see settleRequest).
 */
function withRoomMade(s: MapState, next: LinkMap): Partial<MapState> {
  const before = Object.keys(shownMap(s.map).nodes).length;
  const after = Object.keys(shownMap(next).nodes).length;
  return { ...commit(s, next), settleRequest: s.settleRequest + (before !== after ? 1 : 0) };
}

/**
 * Deletes boxes into the trash as one undo step, or, when that would push
 * the oldest deleted boxes out of a full trash, asks first (`trashWarning`).
 */
function trashing(s: MapState, ids: Iterable<NodeId>): Partial<MapState> {
  const gone = [...ids].filter((id) => s.map.nodes[id]);
  if (gone.length === 0) return {};
  const mapId = s.map.id;
  if (s.map.linkedBoard) {
    // A linked map has no trash of its own: saving puts the boxes in the
    // board's trash (`treeToBoard`), so it's that trash that may be full.
    const run = () =>
      useMapStore.setState((st) => (st.map.id === mapId ? commit(st, deleteNodes(st.map, gone)) : {}));
    const erased = boardErasing(s.map, deleteNodes(s.map, gone));
    return erased.length ? { trashWarning: { kind: "board", action: "delete", erased, run } } : commit(s, deleteNodes(s.map, gone));
  }
  const erased = summarize(trashOverflow(s.map, gone.length));
  if (!erased) return commit(s, trashBoxes(s.map, gone, Date.now()));
  const run = () =>
    useMapStore.setState((st) => (st.map.id === mapId ? commit(st, trashBoxes(st.map, gone, Date.now())) : {}));
  return { trashWarning: { kind: "boxes", erased, run } };
}

/**
 * Deletes steps the Steps way (`trashSteps`: each gap closes, a split goes
 * with its branches) into the trash as one undo step, asking first when
 * that would push the oldest deleted boxes out of a full trash. The map
 * re-tidies to close the gaps.
 */
function trashingSteps(s: MapState, ids: readonly NodeId[]): Partial<MapState> {
  const count = deleteSteps(s.map, ids).gone.size;
  if (count === 0) return {};
  const mapId = s.map.id;
  const done = (st: MapState): Partial<MapState> => ({
    ...commit(st, trashSteps(st.map, ids, Date.now())),
    settleRequest: st.settleRequest + 1,
  });
  const erased = summarize(trashOverflow(s.map, count));
  if (!erased) return done(s);
  const run = () => useMapStore.setState((st) => (st.map.id === mapId ? done(st) : {}));
  return { trashWarning: { kind: "boxes", erased, run } };
}

/**
 * What `next`, an edit of the linked map `map`, would erase for good from
 * its board's trash, oldest first: empty when the board's trash has room,
 * or the edit takes no box away (only then can it put one in the trash).
 * Read against the board as stored, which the save will write over.
 */
function boardErasing(map: LinkMap, next: LinkMap): readonly BoardErased[] {
  if (!next.linkedBoard || Object.keys(map.nodes).every((id) => next.nodes[id as NodeId])) return [];
  const stored = loadBoard(next.linkedBoard);
  if (stored.status !== "ok") return [];
  const result = treeToBoard(stored.record.board, next, Date.now());
  return result.ok ? result.erased : [];
}

/** The board a linked map is written onto, as stored; `null` when there
    is none to read (or the map isn't linked). */
function storedBoard(map: LinkMap) {
  if (!map.linkedBoard) return null;
  const stored = loadBoard(map.linkedBoard);
  return stored.status === "ok" ? stored.record.board : null;
}

/** "Can't undo further: “Rent” was changed in another tab." A linked
    tree's change may have come from BoardKit or another LinkKit tab. */
export function refusedStepText(map: LinkMap, conflicts: readonly MergeConflict[], action: "undo" | "redo"): string {
  const [first] = conflicts;
  const name = first.kind === "arrow" ? first.title : `“${first.title}”`;
  const where = map.linkedBoard ? "in BoardKit or another tab" : "in another tab";
  return `Can't ${action} further: ${name} was changed ${where}.`;
}

/**
 * An undo or redo step taken, or, in a linked map whose board's trash it
 * would overfill (undoing an "add" puts the box in that trash), asked about
 * first. The asked-for step runs only if nothing changed meanwhile.
 */
function stepping(s: MapState, step: history.Step | null, action: "undo" | "redo"): Partial<MapState> {
  if (!step) return {};
  if (step.conflicts.length) {
    // Changed from outside since (step 26): refused, and the history stops here.
    useSyncNotice.getState().say(refusedStepText(s.map, step.conflicts, action));
    return { history: step.history, stepKey: null };
  }
  const problem = boardRefusal(storedBoard(step.map), step.map);
  if (problem) {
    useSyncNotice.getState().say(`Can't ${action} further: ${problem}`);
    return { history: action === "undo" ? { past: [], future: s.history.future } : { past: s.history.past, future: [] }, stepKey: null };
  }
  const apply = (st: MapState): Partial<MapState> => ({
    ...forget(st, step.map),
    // An undone rename of the map (or of the start it follows) shows in the list too.
    ...(step.map.name !== st.map.name ? { maps: upsertMap(st.maps, { id: step.map.id, name: step.map.name }) } : {}),
    history: step.history,
    stepKey: null,
  });
  const erased = boardErasing(s.map, step.map);
  if (erased.length === 0) return apply(s);
  const run = () => useMapStore.setState((st) => (st.map === s.map && st.history === s.history ? apply(st) : {}));
  return { trashWarning: { kind: "board", action, erased, run } };
}

/**
 * Moves a map to the trash: off the list, its stored record kept (saved
 * once more first, so its latest edits go with it). The open map is
 * replaced by the newest other one. An example never tidied was never
 * saved, and was never the user's: it just goes.
 */
function trashMap(id: MapId): void {
  const s = useMapStore.getState();
  if (s.maps.length <= 1 || !s.maps.some((m) => m.id === id)) return;
  const isOpen = id === s.map.id;
  if (isOpen) {
    s.stopEditing();
    // Its pending save must not list it again after it leaves the list.
    cancelSave();
  }
  const map = isOpen ? (useMapStore.getState().needsTidy ? null : useMapStore.getState().map) : loadMap(id, newPageSize());
  // Read fresh, not from the store: another tab may have changed it.
  let trashedMaps = loadMapTrash();
  if (map) {
    saveMap(map);
    const name = s.maps.find((m) => m.id === id)?.name ?? map.name;
    const added = withTrashedMap(trashedMaps, { id, name, boxes: Object.keys(map.nodes).length, deletedAt: Date.now() });
    for (const old of added.erased) deleteStoredMap(old.id);
    trashedMaps = added.trash;
    unlistStoredMap(id);
    saveMapTrash(trashedMaps);
  } else {
    deleteStoredMap(id);
  }
  const left = removeMap(s.maps, id);
  if (!isOpen) {
    const { [id]: _, ...histories } = s.histories;
    useMapStore.setState({ maps: left, histories, trashedMaps });
    return;
  }
  const { map: next, maps } = loadNewest(left);
  // `open` parks the outgoing history only for maps still listed, so the
  // deleted map's history is dropped here rather than kept around.
  if (next) useMapStore.setState((state) => ({ ...open(state, next, maps), trashedMaps }));
  else {
    const blank = blankMap(maps);
    useMapStore.setState((state) => ({ ...open(state, blank, createStored(blank, maps)), trashedMaps }));
  }
}

const isLinkedMap = (map: LinkMap): map is LinkMap & { readonly linkedBoard: string } => !!map.linkedBoard;

/** What "Link to BoardKit" would do to a map, for the question before it. */
export type LinkPreview =
  /** Not offered: not a tree, already linked, or BoardKit's data isn't here
      (each address has its own storage; linking needs the shared site). */
  | { readonly kind: "unavailable" }
  /** The tree doesn't fit a board: each box in the way, in words. */
  | { readonly kind: "refused"; readonly problems: readonly string[] }
  | {
      readonly kind: "ok";
      readonly name: string;
      readonly lists: number;
      readonly cards: number;
      /** Boxes in the map's own trash that move into BoardKit's trash. */
      readonly trashKept: number;
      /** Boxes in the map's own trash with no place on a board, which
          linking erases. */
      readonly trashLost: number;
      /** Names over several lines, which become one line. */
      readonly multiLine: number;
      /** The start has a keep / maybe / cut, which is left behind. */
      readonly startStatus: boolean;
    };

export function linkPreview(map: LinkMap): LinkPreview {
  if (map.kind !== "tree" || map.linkedBoard || !hasBoardList()) return { kind: "unavailable" };
  const problems = boardProblems(map);
  if (problems.length) return { kind: "refused", problems: problems.map((p) => problemText(map, p)) };
  const result = linkTree(map, () => false, createNodeId);
  if (!result.ok) return { kind: "refused", problems: result.problems.map((p) => problemText(map, p)) };
  return {
    kind: "ok",
    name: result.name,
    lists: result.board.listOrder.length,
    // Shown cards only: the board's trash holds cards too.
    cards: result.board.listOrder.reduce((n, id) => n + (result.board.cardOrder[id]?.length ?? 0), 0),
    trashKept: result.trash.kept,
    trashLost: result.trash.lost,
    ...boardLosses(map),
  };
}

/** BoardKit's boards as "Map from a BoardKit board…" lists them, read
    fresh (BoardKit may have changed them since the menu last opened). */
export const boardChoices = (): BoardChoice[] => linkableBoards(listBoards(), boardLinks());

/** A bracket result's undo step: each pick is its own (see `takeBackPick`). */
const PICK_KEY = "pick:";
let picks = 0;

/** The undo step a new box and its first name share. */
const newBoxKey = (id: NodeId) => `new:${id}`;

/** The box just added and still being named (its add step still open), or
    `null`. A tree makes room for it as its name grows. */
export const namingNewBox = (s: Pick<MapState, "editing" | "stepKey">): NodeId | null =>
  s.editing?.kind === "box" && s.stepKey === newBoxKey(s.editing.id) ? s.editing.id : null;

/** The undo step one stretch of typing in a box's notes shares. */
const notesKey = (id: NodeId) => `notes:${id}`;

/** How far down-right each paste or duplicate lands from the boxes it
    copies, so a copy never hides exactly behind them. */
const PASTE_STEP = 24;

/** Pastes a fragment as one undo step, the copies selected. */
function pasteInto(s: MapState, fragment: MapFragment, offset: Point): Partial<MapState> {
  if (!canPaste(s.map) || fragment.nodes.length === 0) return {};
  const pasted = pasteFragment(s.map, fragment, offset);
  return { ...commit(s, pasted.map), ...selecting(pasted.nodeIds), editing: null };
}

/** Where a new step goes before the tree re-tidies (it glides from here):
    just after its parent, in the tree's direction. */
const NEXT_STEP_OFFSET = { TB: { x: 0, y: 96 }, LR: { x: 200, y: 0 } };

/** Where the arrow keys last went in this map (`NavMemory`): session view
    state, kept outside the store so it never re-renders anything. */
let nav: NavMemory = EMPTY_MEMORY;

const globalMapStore = create<MapState>()((set, get) => ({
  ...initialState(),
  selected: null,
  hovered: null,
  hoveredSlot: null,
  group: [],
  clipboard: null,
  editing: null,
  chain: null,
  connecting: null,
  dropping: null,
  selectedLink: null,
  relinking: null,
  tidyRequest: { count: 0, direction: "TB", arrowLength: ARROW_LENGTH_PRESETS.medium, gesture: null },
  history: history.EMPTY_HISTORY,
  stepKey: null,
  histories: {},
  settleRequest: 0,
  placeRequest: null,
  confirmingDelete: null,
  editAfterTidy: null,
  renameSettle: null,
  glideRequest: null,
  trashWarning: null,
  notesOpen: false,

  // The example's first tidy places boxes that were never shown anywhere
  // else: not something to undo back to.
  placeAll: (positions, page, settings, gesture = null) =>
    set((s) => {
      let next = moveNodes(s.map, positions);
      if (page) next = setPage(next, page);
      if (settings) next = setArrowLength(setDirection(next, settings.direction), settings.arrowLength);
      if (s.needsTidy) {
        const edit = s.editAfterTidy;
        // A new tree's start opens for typing, selected, so Tab goes on
        // to its first next step.
        if (edit?.kind === "box" && next.nodes[edit.id]) {
          return { map: next, needsTidy: false, editAfterTidy: null, editing: edit, ...selecting([edit.id]) };
        }
        // A new bracket: its first slot, ready for the first name.
        if (edit?.kind === "player" && next.players?.[edit.id]) return { map: next, needsTidy: false, editAfterTidy: null, editing: edit };
        return { map: next, needsTidy: false, editAfterTidy: null };
      }
      return commit(s, next, gesture && `arrows:${gesture}`);
    }),
  select: (id) => set({ selected: id, group: [], selectedLink: null }),
  hover: (id, slot = null) => set({ hovered: id, hoveredSlot: id ? slot : null }),
  moveSelection: (key) =>
    set((s) => {
      if (!hasTreeShape(s.map.kind) || s.editing) return {};
      // Moving on by key calls off a rename's re-tidy still waiting.
      const off = s.renameSettle ? { renameSettle: null } : {};
      const shown = shownMap(s.map);
      const target = s.selected
        ? moveFrom(shown, s.selected, arrowToMove(key, shown.direction), nav)
        : startOf(shown);
      return target ? { ...off, ...selecting([target]) } : off;
    }),
  selectGroup: (ids) => set((s) => selecting(ids.filter((id) => s.map.nodes[id]))),
  toggleSelected: (id) =>
    set((s) => {
      const now = selectionOf(s);
      return selecting(now.includes(id) ? now.filter((n) => n !== id) : [...now, id]);
    }),
  selectAll: () => set((s) => selecting(Object.keys(shownMap(s.map).nodes) as NodeId[])),
  requestTidy: (change, gesture) =>
    set((s) => ({
      tidyRequest: {
        count: s.tidyRequest.count + 1,
        direction: change?.direction ?? s.map.direction,
        arrowLength: clampArrowLength(change?.arrowLength ?? s.map.arrowLength),
        gesture: gesture ?? null,
      },
    })),

  // Undo and redo apply a recorded patch directly; they never go through
  // `commit`, or undoing would record an "undo the undo" step. Typing is
  // finished first, as if clicked away: otherwise undoing a new box still
  // being named, then redoing, would bring it back without a name. If
  // finishing takes that nameless box away, that is the whole undo.
  undo: () => {
    if (useLinkHold.getState().held[get().map.id]) return;
    const before = get().map;
    get().stopEditing();
    if (get().map !== before) return;
    set((s) => stepping(s, history.undo(s.history, s.map), "undo"));
  },
  redo: () => {
    if (useLinkHold.getState().held[get().map.id]) return;
    get().stopEditing();
    set((s) => stepping(s, history.redo(s.history, s.map), "redo"));
  },

  addBox: (at) => {
    // Normally the old field's blur has already done this; if it never got
    // focus, a nameless box would otherwise be left behind.
    get().stopEditing();
    const { map, nodeId } = addNode(get().map, at);
    set((s) => ({ ...commit(s, map, newBoxKey(nodeId)), editing: { kind: "box", id: nodeId } }));
    return nodeId;
  },
  renameBox: (id, name) => {
    // A box may be blank, except a linked map's start: it is the board's
    // name in BoardKit, which never has a blank one.
    const { map } = get();
    if (!cleanName(name) && map.linkedBoard && id === (map.linkedBoard as NodeId)) return;
    // A linked map's names are BoardKit's card and list titles: one line.
    if (map.linkedBoard) name = oneLine(name);
    // Naming a box just added joins its "add" step (`newBoxKey`); any other
    // rename is a step of its own.
    set((s) => {
      const naming = s.stepKey === newBoxKey(id);
      const done = commit(s, renameNode(s.map, id, name), naming ? s.stepKey : null);
      // A new step makes room as it is typed; any other tree box waits for
      // its new size (the canvas measures it, then `takeRenameSettle`).
      if (naming || !hasTreeShape(s.map.kind) || !done.map) return done;
      return { ...done, renameSettle: { id, map: done.map } };
    });
  },
  takeRenameSettle: () => {
    const { renameSettle, map } = get();
    if (!renameSettle) return false;
    set({ renameSettle: null });
    return renameSettle.map === map;
  },
  cancelDrag: (gesture) =>
    set((s) => {
      if (s.stepKey !== gesture) return {};
      const from = new Map<NodeId, Point>(Object.values(s.map.nodes).map((n) => [n.id, { x: n.x, y: n.y }]));
      const step = history.discardLast(s.history, s.map);
      if (!step) return {};
      return {
        ...forget(s, step.map),
        history: step.history,
        stepKey: null,
        glideRequest: { from, count: (s.glideRequest?.count ?? 0) + 1 },
      };
    }),
  pasteOutline: (id, text, before, after) =>
    set((s) => {
      const lines = parseOutline(text);
      const node = s.map.nodes[id];
      if (!node || lines.length < 2) return {};
      const offset = NEXT_STEP_OFFSET[s.map.direction];
      const at = { x: node.x + offset.x, y: node.y + offset.y };
      const name = cleanName(before + lines[0].text + after);
      // A folded box opens, so what is pasted under it shows.
      const open = setCollapsed(s.map, [id], false);
      const pasted = pasteOutline(open, id, name, lines.slice(1), at, createNodeId);
      const key = s.stepKey === newBoxKey(id) ? s.stepKey : null;
      const done = { ...commit(s, pasted.map, key), editing: null };
      // A tree re-tidies as it grows; any other map keeps its layout, and
      // only the new boxes are placed, beside the box.
      if (s.map.kind === "tree") return { ...done, settleRequest: s.settleRequest + 1 };
      return pasted.added.length ? { ...done, placeRequest: { ids: pasted.added, anchor: id } } : done;
    }),
  pasteList: (text, under) => {
    get().stopEditing();
    const lines = parseOutline(text);
    const s = get();
    const node = under ? s.map.nodes[under] : null;
    if (lines.length === 0 || (under && !node)) return 0;
    const offset = NEXT_STEP_OFFSET[s.map.direction];
    const at = node ? { x: node.x + offset.x, y: node.y + offset.y } : { x: 0, y: 0 };
    // A folded box opens, so what is pasted under it shows.
    const open = under ? setCollapsed(s.map, [under], false) : s.map;
    const pasted = pasteList(open, under, lines, at, createNodeId);
    if (pasted.added.length === 0) return 0;
    set((st) => {
      const done = commit(st, pasted.map);
      if (!done.map) return {};
      if (st.map.kind === "tree") return { ...done, settleRequest: st.settleRequest + 1 };
      return { ...done, ...(under ? {} : selecting(pasted.added)), placeRequest: { ids: pasted.added, anchor: under } };
    });
    // Refused (a tree shared with BoardKit that the list would break): none.
    return pasted.added.every((id) => get().map.nodes[id]) ? pasted.added.length : 0;
  },
  moveBox: (id, to, gesture) => set((s) => commit(s, moveNode(s.map, id, to), gesture ?? null)),
  nudgeBoxes: (positions, shift) =>
    set((s) => {
      const next = moveNodes(shift ? shiftMap(s.map, shift) : s.map, positions);
      if (next === s.map) return {};
      // With no step to join (boxes from another app, tidied in, after the
      // last step or with none), the room made is not something to undo.
      if (s.history.past.at(-1)?.next !== s.map) return { map: next };
      return { map: next, history: history.amendLast(s.history, s.map, next) };
    }),
  refitBracket: (positions, page) =>
    set((s) => {
      if (s.map.kind !== "bracket" || s.needsTidy) return {};
      const next = setPage(moveNodes(s.map, positions), page);
      return next === s.map ? {} : { map: next };
    }),
  setBoxColor: (id, color) => set((s) => commit(s, setNodeColor(s.map, id, color))),
  setBoxNotes: (id, notes) => set((s) => commit(s, setNodeNotes(s.map, id, notes), notesKey(id))),
  setBoxUrl: (id, url) => set((s) => commit(s, setNodeUrl(s.map, id, url))),
  resolveNoteClash: (id, pick) => set((s) => commit(s, resolveNoteClash(s.map, id, pick))),
  openNotes: (id) => {
    get().stopEditing();
    set((s) => (s.map.nodes[id] ? { ...selecting([id]), notesOpen: true } : {}));
  },
  closeNotes: () => set((s) => ({ notesOpen: false, stepKey: s.stepKey?.startsWith("notes:") ? null : s.stepKey })),
  deleteBox: (id) => get().deleteBoxes([id]),
  deleteBoxes: (ids) =>
    set((s) => {
      if (s.map.kind === "steps") {
        // A split takes its branches: asked first, as a tree's branch is.
        const { gone } = deleteSteps(s.map, ids);
        const picked = ids.filter((id) => gone.has(id));
        if (picked.length === 0) {
          const start = ids.find((id) => boxDeleteRefusal(s.map, id));
          if (start) useHint.getState().show(boxDeleteRefusal(s.map, start)!, boxSpot(s.map, start));
          return {};
        }
        return gone.size > picked.length ? { confirmingDelete: { ids: picked, count: gone.size } } : trashingSteps(s, picked);
      }
      if (s.map.kind !== "tree") return trashing(s, ids);
      // A tree asks first when the delete takes boxes after these along.
      const branch = branchesOf(s.map, ids);
      const picked = ids.filter((id) => branch.has(id));
      if (picked.length === 0) {
        const start = ids.find((id) => boxDeleteRefusal(s.map, id));
        if (start) useHint.getState().show(boxDeleteRefusal(s.map, start)!, boxSpot(s.map, start));
        return {};
      }
      return branch.size > picked.length
        ? { confirmingDelete: { ids: picked, count: branch.size } }
        : trashing(s, branch);
    }),
  moveBoxes: (positions, gesture) => set((s) => commit(s, moveNodes(s.map, positions), gesture ?? null)),
  placeBoxes: (positions, shift, gesture) =>
    set((s) => {
      const moved = moveNodes(s.map, positions);
      const { shift: _, ...rest } = moved;
      return commit(s, shift.x || shift.y ? { ...rest, shift } : rest, gesture ?? null);
    }),
  addBoxNear: (at, sizes, place) => {
    get().stopEditing();
    const { size, edge } = place;
    const spot = nearestFreeSpot(get().map, sizes, at, size, { ...place, fallbackSize: size });
    const d = {
      x: Math.max(0, Math.ceil(size.width / 2 + edge - spot.x)),
      y: Math.max(0, Math.ceil(size.height / 2 + edge - spot.y)),
    };
    const { map, nodeId } = addNode(shiftMap(get().map, d), { x: spot.x + d.x, y: spot.y + d.y });
    set((s) => ({ ...commit(s, map, newBoxKey(nodeId)), editing: { kind: "box", id: nodeId } }));
    return nodeId;
  },
  setBoxesColor: (ids, color) => set((s) => commit(s, setNodesColor(s.map, ids, color))),
  setBoxesStatus: (ids, status) => set((s) => withRoomMade(s, setNodesStatus(s.map, ids, status))),
  toggleCut: (ids) =>
    set((s) => {
      const settable = ids.filter((id) => canSetStatus(s.map, id));
      if (settable.length === 0) {
        const box = ids.find((id) => s.map.nodes[id]);
        if (box && s.map.kind === "tree") useHint.getState().show(STATUS_REFUSAL(s.map, box), boxSpot(s.map, box));
        return {};
      }
      // All cut already: uncut them. Otherwise: cut them all.
      const allCut = settable.every((id) => s.map.nodes[id].status === "cut");
      return withRoomMade(s, setNodesStatus(s.map, settable, allCut ? null : "cut"));
    }),
  setHideCut: (hideCut) => set((s) => withRoomMade(s, setHideCut(s.map, hideCut))),
  setArrowStyle: (style) => set((s) => commit(s, setArrowStyle(s.map, style))),
  setLabelStyle: (style) => set((s) => commit(s, setLabelStyle(s.map, style))),
  toggleCollapsed: (ids) =>
    set((s) => {
      const foldable = ids.filter((id) => canCollapse(s.map, id));
      if (foldable.length === 0) {
        const box = ids.find((id) => s.map.nodes[id]);
        const name = box ? s.map.nodes[box].name || "Untitled" : "";
        if (box) useHint.getState().show(`“${name}” has no children to fold away.`, boxSpot(s.map, box));
        return {};
      }
      // All collapsed already: expand them. Otherwise: collapse them all.
      const all = foldable.every((id) => s.map.collapsed.includes(id));
      return withRoomMade(s, setCollapsed(s.map, foldable, !all));
    }),
  copyBoxes: (ids) =>
    set((s) => {
      if (!canPaste(s.map) && ids[0] && s.map.nodes[ids[0]]) {
        useHint.getState().show(PASTE_REFUSAL, boxSpot(s.map, ids[0]));
        return {};
      }
      const fragment = copyFragment(s.map, ids);
      return canPaste(s.map) && fragment.nodes.length > 0 ? { clipboard: { fragment, pastes: 0 } } : {};
    }),
  cutBoxes: (ids) => {
    if (!canPaste(get().map)) return;
    get().copyBoxes(ids);
    get().deleteBoxes(ids);
  },
  paste: (at) =>
    set((s) => {
      if (!s.clipboard) return {};
      if (!canPaste(s.map)) {
        const start = startOf(s.map);
        useHint.getState().show(PASTE_REFUSAL, at ?? (start ? boxSpot(s.map, start) : { x: 0, y: 0 }));
        return {};
      }
      const { fragment, pastes } = s.clipboard;
      const center = fragmentCenter(fragment);
      const step = PASTE_STEP * (pastes + 1);
      const offset = at ? { x: at.x - center.x, y: at.y - center.y } : { x: step, y: step };
      return { ...pasteInto(s, fragment, offset), clipboard: { fragment, pastes: pastes + 1 } };
    }),
  duplicateBoxes: (ids) => set((s) => pasteInto(s, copyFragment(s.map, ids), { x: PASTE_STEP, y: PASTE_STEP })),
  confirmDelete: () =>
    set((s) =>
      !s.confirmingDelete
        ? {}
        : s.map.kind === "steps"
          ? { ...trashingSteps(s, s.confirmingDelete.ids), confirmingDelete: null }
          : { ...trashing(s, branchesOf(s.map, s.confirmingDelete.ids)), confirmingDelete: null },
    ),
  cancelDelete: () => set({ confirmingDelete: null }),
  confirmTrashWarning: () => {
    const pending = get().trashWarning;
    set({ trashWarning: null });
    pending?.run();
  },
  cancelTrashWarning: () => set({ trashWarning: null }),
  restoreBoxes: (entryId) =>
    set((s) => {
      const next = restoreFromTrash(s.map, entryId);
      if (next === s.map) return {};
      const back = (s.map.trash.find((e) => trashEntryId(e) === entryId)?.nodes ?? []).map((n) => n.id);
      const shown = shownMap(next);
      return {
        ...commit(s, next),
        ...selecting(back.filter((id) => shown.nodes[id])),
        settleRequest: s.settleRequest + (hasTreeShape(next.kind) ? 1 : 0),
      };
    }),
  forgetBoxes: (entryId) => set((s) => commit(s, forgetTrashEntry(s.map, entryId))),
  emptyTrash: () => {
    for (const m of loadMapTrash()) deleteStoredMap(m.id);
    saveMapTrash([]);
    set((s) => ({ ...commit(s, emptyTrash(s.map)), trashedMaps: [] }));
  },
  restoreMap: (id) => {
    if (!get().trashedMaps.some((m) => m.id === id)) return;
    get().stopEditing();
    flushSave();
    const trashedMaps = withoutTrashedMap(loadMapTrash(), id);
    saveMapTrash(trashedMaps);
    const map = loadMap(id, newPageSize());
    if (!map) {
      // Unreadable (`loadMap` has copied it aside): nothing to put back.
      deleteStoredMap(id);
      set({ trashedMaps });
      return;
    }
    // Saved again, which lists it at the end, as the newest map.
    set((state) => ({ ...open(state, map, createStored(map, state.maps)), trashedMaps }));
  },
  eraseMap: (id) => {
    if (!get().trashedMaps.some((m) => m.id === id)) return;
    deleteStoredMap(id);
    const trashedMaps = withoutTrashedMap(loadMapTrash(), id);
    saveMapTrash(trashedMaps);
    set({ trashedMaps });
  },
  addNextStep: (from, at, room = UNMEASURED_ROOM) => {
    // Enter on the box added last from `from`: the next goes beside it.
    const last = get().chain?.parent === from ? get().map.nodes[get().chain!.box] : undefined;
    get().stopEditing();
    const { map } = get();
    const parent = map.nodes[from];
    if (map.kind === "connections" && parent) {
      const offset = NEXT_STEP_OFFSET[map.direction];
      const start = last && map.nodes[last.id] ? { x: last.x, y: last.y } : { x: parent.x + offset.x, y: parent.y + offset.y };
      const spot = at ?? besideSpot(map, room.sizes, start, map.direction, room.size, { ...room, fallbackSize: room.size });
      // Kept on the page: its left and top edges hold it back, or on the
      // whiteboard everything else makes way.
      const d = {
        x: Math.max(0, Math.ceil(room.size.width / 2 + room.edge - spot.x)),
        y: Math.max(0, Math.ceil(room.size.height / 2 + room.edge - spot.y)),
      };
      const added = addNextStep(room.whiteboard ? shiftMap(map, d) : map, from, { x: spot.x + d.x, y: spot.y + d.y });
      if (!added) return null;
      set((s) => ({
        ...commit(s, added.map, newBoxKey(added.nodeId)),
        editing: { kind: "box", id: added.nodeId },
        chain: { box: added.nodeId, parent: from },
      }));
      return added.nodeId;
    }
    if (map.kind === "steps" && parent) {
      // Tab on a Choice or Parallel adds a branch; on anything else a step.
      const type = stepTypeOf(map, from);
      return type === "choice" || type === "parallel" ? get().addStepBranch(from) : get().addStep(from, "step");
    }
    if (map.kind !== "tree" || !parent) return null;
    // The UI doesn't offer it then; this is the last word.
    const refusal = nextStepRefusal(map, from);
    if (refusal) {
      useHint.getState().show(refusal, at ?? boxSpot(map, from));
      return null;
    }
    const offset = NEXT_STEP_OFFSET[map.direction];
    // A collapsed box opens first, so the new step shows (one undo step).
    const open = setCollapsed(map, [from], false);
    const added = addNextStep(open, from, at ?? { x: parent.x + offset.x, y: parent.y + offset.y });
    if (!added) return null;
    // The last guard: a linked tree that was already out of a board's shape.
    const problem = linkedProblem(added.map);
    if (problem) {
      useSyncNotice.getState().say(`Not in a map shared with BoardKit: ${problem}`);
      return null;
    }
    if (useLinkHold.getState().held[map.id]) return null;
    set((s) => ({
      ...commit(s, added.map, newBoxKey(added.nodeId)),
      // Selected too, so Tab adds the next one under it (TreeKit's).
      ...selecting([added.nodeId]),
      editing: { kind: "box", id: added.nodeId },
      settleRequest: s.settleRequest + 1,
    }));
    return added.nodeId;
  },

  addStep: (from, type) => {
    get().stopEditing();
    const { map } = get();
    if (map.kind !== "steps" || !map.nodes[from]) return null;
    const refusal = addNextRefusal(map, from, type);
    const added = refusal ? null : addNext(map, from, type);
    if (!added) {
      if (refusal) useHint.getState().show(refusal, boxSpot(map, from));
      return null;
    }
    // The first new step opens for typing (a split's first branch). Its add
    // step stays open while it is named, so Esc on it blank takes the
    // whole add back.
    const first = added.nodeIds[0];
    set((s) => ({
      ...commit(s, added.map, newBoxKey(first)),
      ...selecting([first]),
      editing: { kind: "box", id: first },
      settleRequest: s.settleRequest + 1,
    }));
    return first;
  },
  addStepBranch: (at) => {
    get().stopEditing();
    const added = addBranch(get().map, at);
    if (!added) return null;
    set((s) => ({
      ...commit(s, added.map, newBoxKey(added.nodeId)),
      ...selecting([added.nodeId]),
      editing: { kind: "box", id: added.nodeId },
      settleRequest: s.settleRequest + 1,
    }));
    return added.nodeId;
  },
  joinHere: (at) => {
    get().stopEditing();
    const split = parallelJoins(get().map).offers.get(at);
    const joined = split ? joinBranches(get().map, split) : null;
    if (!joined) return null;
    set((s) => ({
      ...commit(s, joined.map, joined.added ? newBoxKey(joined.nodeId) : null),
      ...selecting([joined.nodeId]),
      // A new join opens for typing; an existing one keeps its name.
      editing: joined.added ? { kind: "box", id: joined.nodeId } : null,
      settleRequest: s.settleRequest + 1,
    }));
    return joined.nodeId;
  },
  setHideNumbers: (hide) => set((s) => commit(s, setHideNumbers(s.map, hide))),

  renamePlayer: (id, name) => set((s) => commit(s, renamePlayer(s.map, id, name))),
  pastePlayers: (from, text) => {
    const pasted = pasteNames(get().map, from, text);
    set((s) => commit(s, pasted.map));
    if (pasted.ignored > 0) {
      const more = pasted.ignored === 1 ? "1 name was" : `${pasted.ignored} names were`;
      useSyncNotice.getState().say(`Filled ${pasted.filled} slots; ${more} left over (no slots below).`);
    }
    return { filled: pasted.filled, ignored: pasted.ignored };
  },
  editNextPlayer: (from, step) => {
    const slots = firstRoundSlots(get().map);
    const next = slots[slots.findIndex((p) => p.player === from) + step];
    set(next ? { editing: { kind: "player", id: next.player }, stepKey: null } : { editing: null, stepKey: null });
  },
  pickWinner: (match, slot) => {
    const s = get();
    const edit = pickWinner(s.map, match, slot);
    if (!edit) {
      const node = s.map.nodes[match];
      if (node) useHint.getState().show(EMPTY_SLOT_HINT, node);
      return null;
    }
    const key = `${PICK_KEY}${match}:${++picks}`;
    set((st) => ({ ...commit(st, edit.map, key), ...selecting([match]) }));
    // One undo step takes the result and everything it cleared back.
    const cleared = clearedText(edit.cleared);
    if (cleared) useSyncNotice.getState().say(cleared, { label: "Undo", run: () => get().undo() });
    return key;
  },
  takeBackPick: (key) =>
    set((s) => {
      if (s.stepKey !== key) return {};
      const step = history.discardLast(s.history, s.map);
      if (!step) return {};
      useSyncNotice.getState().dismiss();
      return { ...forget(s, step.map), history: step.history, stepKey: null };
    }),

  connect: (from, to) => {
    const added = addLink(get().map, from, to);
    if (added.linkId === null) return false;
    set((s) => ({ ...commit(s, added.map), settleRequest: s.settleRequest + (hasTreeShape(s.map.kind) ? 1 : 0) }));
    return true;
  },
  setConnecting: (connecting) => set({ connecting }),
  setDropping: (dropping) => set({ dropping }),
  moveToParent: (id, parent, before, gesture) =>
    set((s) => {
      const verdict = canMove(s.map, id, parent);
      if (!verdict.ok) {
        useSyncNotice.getState().say(moveRefusalText(s.map, id, parent, verdict.reason));
        return {};
      }
      // A collapsed box opens first, so the moved box shows (as for a new
      // next step).
      const next = moveUnder(setCollapsed(s.map, [parent], false), id, parent, before);
      if (next === s.map) return {};
      // The moved box ends up picked, so its new way back to the start
      // lights up: after the re-tidy it may sit where it was before, and
      // only its arrow would show that anything happened.
      return { ...commit(s, next, gesture ?? null), ...selecting([id]), settleRequest: s.settleRequest + 1 };
    }),
  moveStep: (id, spot, at, gesture) =>
    set((s) => {
      const refusal = moveStepRefusal(s.map, id, spot);
      if (refusal) {
        useHint.getState().show(refusal, at);
        return {};
      }
      const next = moveStep(s.map, id, spot);
      if (next === s.map) return {};
      // Picked, as a moved tree box is: its new place and number show.
      return { ...commit(s, next, gesture ?? null), ...selecting([id]), settleRequest: s.settleRequest + 1 };
    }),
  // A tree makes room for a new or changed label at once (the label and
  // the room are one undo step, see settleRequest), so it never covers a box.
  setLinkLabel: (id, label) =>
    set((s) => {
      const next = setLinkLabel(s.map, id, label);
      const settle = next !== s.map && hasTreeShape(next.kind) ? 1 : 0;
      return { ...commit(s, next), settleRequest: s.settleRequest + settle };
    }),
  deleteLink: (id, at) =>
    set((s) => {
      const refusal = linkDeleteRefusal(s.map, id);
      if (refusal) {
        useHint.getState().show(refusal, at ?? linkSpot(s.map, id));
        return {};
      }
      if (!s.map.links[id]) return {};
      return { ...commit(s, deleteLink(s.map, id)), selectedLink: null };
    }),
  selectLink: (id) => set({ selectedLink: id, selected: null, group: [] }),
  setRelinking: (relinking) => set({ relinking }),
  reconnect: (id, end, box, at) =>
    set((s) => {
      const link = s.map.links[id];
      const check = relinkCheck(s.map, id, end, box);
      if (!link || check.kind === "same") return {};
      if (check.kind === "refused") {
        useHint.getState().show(check.text, at);
        return {};
      }
      if (!hasTreeShape(s.map.kind)) return { ...commit(s, reconnectLink(s.map, id, end, box).map), selectedLink: id };
      // A tree (or Steps, where only a join's arrow gets here): the box the arrow leads to goes under `box`. One of several
      // ways in only changes this arrow; an only way in moves the branch.
      const child = link.to;
      const several = Object.values(s.map.links).filter((l) => l.to === child).length > 1;
      const open = setCollapsed(s.map, [box], false);
      const next = several ? reconnectLink(open, id, "from", box).map : moveUnder(open, child, box, null);
      if (next === s.map) return {};
      // The moved box ends up picked: its new way back to the start lights up.
      return { ...commit(s, next), ...selecting([child]), settleRequest: s.settleRequest + 1 };
    }),

  newMap: () => {
    get().stopEditing();
    flushSave();
    set((s) => {
      const map = blankMap(s.maps);
      return open(s, map, createStored(map, s.maps));
    });
  },
  duplicateMap: () => {
    get().stopEditing();
    flushSave();
    const s = get();
    const map = duplicateMap(s.map, createMapId(), copyName(s.map.name, s.maps));
    set(open(s, map, createStored(map, s.maps)));
  },
  forkBranch: (id) => {
    get().stopEditing();
    flushSave();
    const s = get();
    const from = s.map.name;
    const map = forkBranch(s.map, id, createMapId(), s.maps.map((m) => m.name));
    if (!map) return;
    set((st) => open(st, map, createStored(map, st.maps), true));
    useSyncNotice.getState().say(`Forked into a new map. “${from}” is unchanged, in the map menu.`);
  },
  importMaps: (incoming) => {
    if (incoming.length === 0) return;
    get().stopEditing();
    flushSave();
    set((s) => {
      let maps = s.maps;
      for (const map of incoming) maps = createStored(map, maps);
      return open(s, incoming[0], maps, true);
    });
  },
  newTree: () => {
    get().stopEditing();
    flushSave();
    const { map, startId } = createTree(createMapId(), untitledName(get().maps), newPageSize());
    // Saved at once, like a new map; the first tidy centres the start box,
    // then its name opens for typing (select-all, so typing replaces
    // "Start", and leaving it empty keeps "Start").
    set((s) => ({ ...open(s, map, createStored(map, s.maps), true), editAfterTidy: { kind: "box", id: startId } }));
  },
  newSteps: (preset = "blank") => {
    get().stopEditing();
    flushSave();
    const { map, startId } = createSteps(createMapId(), untitledName(get().maps), newPageSize(), preset);
    // As a new tree: saved at once, its first step's name open for typing
    // once the first tidy has shown it (a blank one only).
    set((s) => ({
      ...open(s, map, createStored(map, s.maps), true),
      editAfterTidy: preset === "blank" ? { kind: "box", id: startId } : null,
    }));
  },
  newBracket: (size) => {
    get().stopEditing();
    flushSave();
    const { map, firstPlayer } = createBracket(createMapId(), untitledName(get().maps), newPageSize(), size);
    // As a new tree: saved at once, and once the first tidy has shown it,
    // the first slot of round 1 opens for typing.
    set((s) => ({ ...open(s, map, createStored(map, s.maps), true), editAfterTidy: { kind: "player", id: firstPlayer } }));
  },
  replaceBracket: (next) => {
    get().stopEditing();
    set((s) => (s.map.kind === "bracket" && next.id === s.map.id ? commit(s, next) : {}));
  },
  newFromTemplate: (map) => {
    get().stopEditing();
    flushSave();
    set((s) => {
      // A second map from one template is "Project plan 2".
      const named = { ...map, name: numberedName(map.name, s.maps.map((m) => m.name)) };
      return open(s, named, createStored(named, s.maps), true);
    });
  },
  switchMap: (id) => {
    if (id === get().map.id) return;
    get().stopEditing();
    flushSave();
    const map = loadMap(id, newPageSize());
    if (!map) {
      // Missing, or unreadable -- in which case `loadMap` has already copied
      // it aside. Either way there is nothing to open, so it leaves the list
      // rather than stay there as a dead entry.
      deleteStoredMap(id);
      set((s) => ({ maps: removeMap(s.maps, id) }));
      return;
    }
    // Listed under the name it shows (a linked map's board may have been
    // renamed in BoardKit since the list was read); in memory only.
    set((s) => open(s, map, upsertMap(s.maps, { id: map.id, name: map.name })));
  },
  renameMap: (name) =>
    set((s) => {
      // A linked tree's name is its start box's (the board's): an edit.
      const start = s.map.linkedBoard ? startOf(s.map) : null;
      if (start) return cleanName(name) ? commit(s, renameNode(s.map, start, name)) : {};
      const map = renameMap(s.map, name);
      return map === s.map ? {} : { map, maps: upsertMap(s.maps, { id: map.id, name: map.name }), ...touchStarter(s) };
    }),
  deleteMap: (id) => {
    const s = get();
    if (s.maps.length <= 1 || !s.maps.some((m) => m.id === id)) return;
    const erased = mapTrashOverflow(s.trashedMaps);
    if (!erased) return trashMap(id);
    const summary = { name: erased.name, boxes: erased.boxes, deletedAt: erased.deletedAt };
    set({ trashWarning: { kind: "map", erased: summary, run: () => trashMap(id) } });
  },
  restoreMaps: (incoming) => {
    get().stopEditing();
    flushSave();
    const s = get();
    // A deleted map counts as here: it is in the trash, to restore from there.
    const { add, alreadyHere } = mapsToRestore([...s.maps, ...s.trashedMaps], incoming);
    if (add.length === 0) return { added: 0, alreadyHere };
    let maps = s.maps;
    for (const map of add) maps = createStored(map, maps);
    // The untouched example goes: it was never the user's. If it is open,
    // its pending save (or first tidy) must not bring it back.
    const starter = s.starter !== null && maps.some((m) => m.id === s.starter) ? s.starter : null;
    if (starter !== null) {
      if (starter === s.map.id) cancelSave();
      deleteStoredMap(starter);
      maps = removeMap(maps, starter);
      saveStarterId(null);
    }
    const newest = add[add.length - 1];
    // A frame stays on its own map; the restored ones are in the list.
    if (embedded()) set({ maps, starter: null });
    else set((state) => ({ ...open(state, newest, maps), starter: null }));
    return { added: add.length, alreadyHere };
  },

  linkToBoard: () => {
    get().stopEditing();
    flushSave();
    const s = get();
    if (s.needsTidy) return false;
    const result = linkTree(s.map, boardExists, createNodeId);
    if (!result.ok) return false;
    if (!isLinkedMap(result.map) || !linkStoredMap(result.map, result.name, result.board)) {
      useSyncNotice.getState().say("Couldn't link to BoardKit: the browser's storage refused it. Nothing was changed.");
      return false;
    }
    const map = result.map;
    set({
      ...forget(s, map),
      ...touchStarter(s),
      maps: upsertMap(s.maps, { id: map.id, name: map.name }),
      history: history.EMPTY_HISTORY,
      stepKey: null,
      confirmingDelete: null,
    });
    return true;
  },
  unlinkFromBoard: () => {
    get().stopEditing();
    flushSave();
    const s = get();
    if (!s.map.linkedBoard) return;
    const map = unlinked(s.map);
    useLinkHold.getState().release(map.id);
    set({ ...forget(s, map), history: history.EMPTY_HISTORY, stepKey: null, confirmingDelete: null });
    // Stored at once, so a BoardKit tab's change from now on no longer
    // reaches this map.
    saveMap(map);
  },

  openBoardAsMap: (boardId) => {
    get().stopEditing();
    flushSave();
    const choice = boardChoices().find((c) => c.id === boardId);
    const read = loadBoard(boardId);
    if (!choice || choice.reason || read.status !== "ok") {
      useSyncNotice.getState().say(choice?.reason ?? "That board is no longer in BoardKit.");
      return false;
    }
    const { map: blank } = createTree(createMapId(), choice.name, newPageSize());
    const { map } = mapFromBoard(blank, boardId, choice.name, read.record.board);
    // Saved at once (the board is only read: it gives the same board back)
    // and tidied before it shows, like a new map with tree rules.
    set((s) => open(s, map, createStored(map, s.maps), true));
    return true;
  },

  enterOnBox: (id, name, room) => {
    const s = get();
    const node = s.map.nodes[id];
    if (!node) return s.stopEditing();
    // Only a box still being named for the first time goes on.
    const chain = s.chain?.box === id && s.stepKey === newBoxKey(id) ? s.chain : null;
    if (name !== node.name) s.renameBox(id, name);
    // A flowchart's split: on to its next branch still without a name.
    const branch = nextUnnamedBranch(get().map, id);
    if (branch) {
      get().stopEditing();
      set({ editing: { kind: "box", id: branch }, ...selecting([branch]) });
      return;
    }
    if (!chain) return get().stopEditing();
    // Left blank: the chain stops here, and the blank box goes (as Esc).
    if (get().map.nodes[id]?.name === "") return get().stopEditing(true);
    get().addNextStep(chain.parent, undefined, room);
  },
  startEditing: (editing) => set({ editing, chain: null }),
  stopEditing: (cancelled = false) =>
    set((s) => {
      const e = s.editing;
      if (cancelled && e?.kind === "box" && s.map.nodes[e.id]?.name === "" && s.stepKey === newBoxKey(e.id)) {
        // Esc on a box just added, still blank: its "add" step is taken
        // back and forgotten, as if it had never been added.
        const step = history.discardLast(s.history, s.map);
        // Its parent is selected again, ready for another Tab.
        const parent = Object.values(s.map.links).find((l) => l.to === e.id)?.from;
        const back = parent && step?.map.nodes[parent] ? selecting([parent]) : {};
        if (step) return { ...forget({ ...s, ...back }, step.map), history: step.history, stepKey: null, editing: null, chain: null };
      }
      // A new tree step just named: its final size is known now, so the
      // tree makes room for it (joined to the same step, see settleRequest).
      const named = e?.kind === "box" && hasTreeShape(s.map.kind) && s.stepKey === newBoxKey(e.id);
      // Typing is over: a later rename of this box is its own step.
      return { editing: null, chain: null, stepKey: null, settleRequest: s.settleRequest + (named ? 1 : 0) };
    }),
}));

/**
 * The store a component reads: the open map's (this module's), or another
 * one given by `MapStoreContext`. The gauntlet whiteboard draws maps that
 * nobody is editing from read-only copies of their saved records, with the
 * same components (`app/whiteboard/`): those copies come in through the
 * context. `getState`, `setState` and `subscribe` are always the open
 * map's: whatever acts (a click, a key) acts on the map being edited, and
 * a read-only copy never takes the pointer.
 */
export const MapStoreContext = createContext<StoreApi<MapState> | null>(null);

/** The store this component's map is in (see `MapStoreContext`). */
export const useMapStoreApi = (): StoreApi<MapState> => useContext(MapStoreContext) ?? globalMapStore;

function useMapStoreHere(): MapState;
function useMapStoreHere<T>(selector: (s: MapState) => T): T;
function useMapStoreHere<T>(selector?: (s: MapState) => T): T | MapState {
  return useStore(useMapStoreApi(), (selector ?? ((s: MapState) => s)) as (s: MapState) => T | MapState);
}

export const useMapStore = Object.assign(useMapStoreHere, {
  getState: globalMapStore.getState,
  setState: globalMapStore.setState,
  subscribe: globalMapStore.subscribe,
  getInitialState: globalMapStore.getInitialState,
});

/** The maps this visit started with (the saved list as LinkKit opened). A
    map made since (new, duplicated, from a template or a board, restored)
    was never opened from storage: it shows at 100%, not fitted to the
    window (fit to view is for opening a saved map, `MapCanvas`). */
const atStart: ReadonlySet<string> = new Set(useMapStore.getState().maps.map((m) => m.id));
export const savedBeforeThisVisit = (id: string): boolean => atStart.has(id);

/*
 * Other tabs. Two tabs of LinkKit may have the same map open. Each saves
 * the whole map, so without this the last save would silently undo the
 * other's changes. Two halves (BoardKit's design):
 *
 *  - Every save checks the record's `rev` first and merges in what another
 *    tab stored since (`persistMap.ts`, `domain/merge.ts`); the merged map
 *    comes back here through `onMapMerged`.
 *  - The browser's `storage` event, which fires in every *other* tab of the
 *    same address when one tab writes, brings another tab's save in at
 *    once, merged with whatever this tab has not saved yet.
 *
 * Taking in another tab's change keeps this map's undo history (step 26):
 * an undo then puts back only the items its step changed, and is refused
 * when one of them was changed in the other tab too (`domain/history.ts`).
 */

/** Puts `map` on screen as the open map, keeping every object that didn't
    change (`shareUnchanged`), so only what the other tab changed
    re-renders. */
function adoptMap(map: LinkMap): void {
  useMapStore.setState((s) => {
    const next = shareUnchanged(s.map, map);
    if (next === s.map) return {};
    // Box places are LinkKit's own; BoardKit only changes the tree's shape.
    // When it does (a card made, deleted, reordered or moved to another
    // list), the tree re-tidies so the boxes are drawn in the new order.
    const reshaped = !!next.linkedBoard && !sameShape(s.map, next);
    return {
      ...forget(s, next),
      settleRequest: s.settleRequest + (reshaped ? 1 : 0),
      maps: upsertMap(s.maps, { id: next.id, name: next.name }),
      // Undo keeps working: a step is undone item by item from now on, and
      // one whose item changed here too is refused (`domain/history.ts`).
      stepKey: null,
      confirmingDelete: null,
    };
  });
}

/** The open map went away in another tab (trashed or erased): the newest
    map left opens, and the user is told. */
function leaveGoneMap(name: string, erased: boolean): void {
  const s = useMapStore.getState();
  // A trashed map keeps this tab's last edits (it can be restored); an
  // erased one is gone, and a save would bring it back.
  if (erased) cancelSave();
  else flushSave();
  // A frame shows only its own map: it says the map is gone instead of
  // opening another.
  if (embedded()) {
    setEmbedStatus("deleted");
    return;
  }
  const left = removeMap(s.maps, s.map.id);
  const { map: next, maps } = loadNewest(left);
  if (next) useMapStore.setState((state) => open(state, next, maps));
  else {
    const blank = blankMap(maps);
    useMapStore.setState((state) => open(state, blank, createStored(blank, maps)));
  }
  useSyncNotice.getState().mapDeleted(name);
}

/** Another tab changed the map list or the deleted maps: both are read
    again. The open map stays listed while it is waiting for its first
    tidy (it isn't stored yet); if another tab deleted it, the newest map
    left opens. */
function pullLists(): void {
  const s = useMapStore.getState();
  const trashedMaps = loadMapTrash();
  let maps = loadRegistry();
  if (trashedMaps.some((m) => m.id === s.map.id)) {
    useMapStore.setState({ maps: upsertMap(maps, { id: s.map.id, name: s.map.name }), trashedMaps });
    leaveGoneMap(s.map.name, false);
    return;
  }
  if (!maps.some((m) => m.id === s.map.id)) maps = upsertMap(maps, { id: s.map.id, name: s.map.name });
  useMapStore.setState({ maps, trashedMaps });
}

/** Another tab stored (or erased) map `id`. Only the open map needs
    anything now; any other map is read fresh when it is opened. */
function pullMap(id: MapId, removed: boolean): void {
  // Stored again (another tab restored it from a file): writable again.
  if (!removed) allowMapWrites(id);
  const s = useMapStore.getState();
  if (id !== s.map.id || s.needsTidy) {
    if (removed) forgetMapDeletedElsewhere(id);
    return;
  }
  const result = catchUpMap(id, s.map);
  if (result.kind === "merged") adoptMap(result.map);
  else if (result.kind === "deleted") leaveGoneMap(s.map.name, true);
}

// A save that merged in another tab's save. Applied once the current store
// update is over: a save can happen inside one (switching maps flushes the
// outgoing map's save), and setting state from inside it would be lost.
onMapMerged((id, from, merged) =>
  queueMicrotask(() => {
    const s = useMapStore.getState();
    if (s.map.id !== id) return;
    // If this tab changed the map again since `from`, that change is kept
    // on top too.
    adoptMap(mergeMaps(from, s.map, merged).map);
  }),
);

/** Starts following other tabs' saves. Called once from `main.tsx`. */
export function initOtherTabs(): void {
  window.addEventListener("storage", (event) => {
    // `key` is null when another tab cleared all of storage: nothing to merge.
    if (event.key === null || event.storageArea !== localStorage) return;
    takeStoredElsewhere(event.key, event.newValue === null);
  });
}

/**
 * Another tab stored (or removed, `removed`) storage key `key`; on the
 * gauntlet whiteboard also BoardKit on the same page (which the browser's
 * `storage` event never tells of).
 */
export function takeStoredElsewhere(key: string, removed: boolean): void {
  if (isListKey(key)) {
    pullLists();
    return;
  }
  const id = mapIdOfKey(key);
  if (id) {
    pullMap(id, removed);
    return;
  }
  // BoardKit's list holds the boards' names: a linked map listed here
  // shows its board's (`loadRegistry`), so the list is read again.
  if (isBoardListKey(key)) pullLists();
  // BoardKit (on the shared site) saved the open linked tree's board, or
  // its list, which holds the board's name.
  const { map } = useMapStore.getState();
  if (map.linkedBoard && (isBoardListKey(key) || boardIdOfKey(key) === map.linkedBoard)) {
    pullMap(map.id, false);
  }
}

/**
 * The gauntlet whiteboard is done with the open map (its widget stopped
 * being edited): typing ends, its waiting save is written, and an empty
 * placeholder takes its place, never shown or saved (it waits for a tidy
 * that never runs, as in a frame whose map isn't there). The map's undo
 * history is kept for when it opens again.
 */
export function closeOpenMap(): void {
  const s = useMapStore.getState();
  s.stopEditing();
  flushSave();
  useMapStore.setState((state) => open(state, exampleMap(newPageSize()), state.maps, true));
}

// The notes panel follows the selection (TreeKit's): showing another box
// ends the open notes' undo step, and picking no box (or several) closes
// the panel.
useMapStore.subscribe((s, prev) => {
  if (s.selected === prev.selected || !s.notesOpen) return;
  const stepKey = s.stepKey?.startsWith("notes:") ? null : s.stepKey;
  useMapStore.setState(s.selected ? { stepKey } : { notesOpen: false, stepKey });
});

// Every selection in a tree, by key or click, is remembered, so ↑ then ↓
// (or ↓ then ↑ into a box with two parents) comes back the same way.
useMapStore.subscribe((s, prev) => {
  if (s.map.id !== prev.map.id) nav = EMPTY_MEMORY;
  if (hasTreeShape(s.map.kind) && s.selected && s.selected !== prev.selected) {
    nav = remember(nav, s.map, prev.selected, s.selected);
  }
});

/** Where a box added on the whiteboard goes (`addBoxNear`): its size
    before it is measured, the clear space kept from the page's edges and
    round other boxes, and how far apart and how far out the nearest free
    spot is looked for. */
export interface WhiteboardPlace {
  readonly size: Size;
  readonly edge: number;
  readonly clearance: number;
  readonly step: number;
  readonly reach: number;
}
