import { fillBracket, type FilledBracket } from "../../domain/filledBracket";
import { createMapId } from "../../domain/ids";
import { createMap, duplicateMap } from "../../domain/map";
import { copyName } from "../../domain/registry";
import type { LinkMap } from "../../domain/types";
import { numberedName, UNTITLED_MAP } from "../../domain/names";
import { hasTreeShape, type MapId, type NodeId, type Point, type Size } from "../../domain/types";
import { WHITEBOARD_ADD } from "../../features/map/layoutConfig";
import { placeBracket } from "../../features/map/placeBracket";
import { boxSizes, MAP_PAGE_ATTRIBUTE } from "../../features/map/pageMarkers";
import { setEmbedStatus } from "../../store/embed";
import { mapFromBoard } from "../../domain/bridge";
import { createTree } from "../../domain/tree";
import { boardChoices, closeOpenMap, newPageSize, takeStoredElsewhere, useMapStore } from "../../store/mapStore";
import { loadBoard } from "../../store/persistBoard";
import { deleteStoredMap, mapKey, peekMap, peekMapList, saveMap } from "../../store/persistMap";
import { wroteHere } from "../../store/storedHere";
import { useSaveHealth } from "../../store/saveHealth";
import { cancelSave, flushSave } from "../../store/saveQueue";

/**
 * The gauntlet whiteboard's ways in to LinkKit's maps: the list (its Map
 * picker), a new map, and opening and closing the one map being edited.
 * Reading never writes (`peekMapList`, `peekMap`).
 */

/** LinkKit's maps, in its order, as its map menu lists them. */
export const whiteboardMaps = (): { readonly id: string; readonly name: string }[] => peekMapList().map((m) => ({ id: m.id, name: m.name }));

/**
 * A new, empty map, as LinkKit's own "New map" makes one ("Untitled map",
 * or "Untitled map 2", ... when that is taken), stored at once so LinkKit
 * lists it. Nothing is opened, and which map LinkKit itself opens next is
 * left as it is. `null` when it could not be stored (storage full).
 * `again`: the same map once more, after `deleteEmptyWhiteboardMap` (its
 * widget came back: a redo, an undo of its delete).
 */
export function createWhiteboardMap(again?: { readonly id: string; readonly name: string }): { readonly id: string; readonly name: string } | null {
  const name = again?.name ?? numberedName(UNTITLED_MAP, peekMapList().map((m) => m.name));
  const map = createMap((again?.id as MapId | undefined) ?? createMapId(), name, newPageSize());
  saveMap(map);
  if (useSaveHealth.getState().failing.includes(mapKey(map.id))) {
    // Not kept: nothing on the whiteboard shows it.
    deleteStoredMap(map.id);
    return null;
  }
  return { id: map.id, name };
}

/**
 * A new bracket from a list of teams and matches (`FilledBracket`: an NBA
 * play-in, a cup), the results already known filled in, stored at once so
 * LinkKit lists it. Nothing is opened. `refused`: why not, when the list
 * has a mistake or it could not be stored (storage full).
 */
export function createFilledWhiteboardBracket(
  filled: FilledBracket,
): { readonly id: string; readonly name: string } | { readonly refused: string } {
  const name = numberedName(filled.name, peekMapList().map((m) => m.name));
  const made = fillBracket(createMapId(), newPageSize(), { ...filled, name });
  if ("refused" in made) return made;
  return writeWhiteboardMap(placeBracket(made.map)) ? { id: made.map.id, name } : { refused: STORAGE_FULL };
}

/**
 * Puts bracket `id` back to `filled` (the list it was made from, or a newer
 * one): its teams, matches and known results, every pick since gone. Its
 * name stays. One undo step (`onMapHistory`, `undoMap`), whether the
 * bracket is being edited or not. Why not, as text, or `null` when done.
 */
export function resetFilledWhiteboardBracket(id: string, filled: FilledBracket): { readonly refused: string } | null {
  const wasOpen = useMapStore.getState().map.id === id;
  if (!openWhiteboardMap(id)) return { refused: "That map is no longer in LinkKit." };
  try {
    const { map, replaceBracket } = useMapStore.getState();
    if (map.kind !== "bracket") return { refused: "That map isn't a bracket." };
    const made = fillBracket(map.id, map.page, { ...filled, name: map.name }, map);
    if ("refused" in made) return made;
    // The page's own settings stay as they are.
    const { nodes, links, players, roundNames } = made.map;
    const { roundNames: _, ...kept } = map;
    replaceBracket(placeBracket({ ...kept, nodes, links, players, ...(roundNames ? { roundNames } : {}) }));
    flushSave();
    return null;
  } finally {
    if (!wasOpen) closeOpenMap();
  }
}

const STORAGE_FULL = "The map could not be saved: this browser's storage is full.";

/**
 * Deletes a map made with `createWhiteboardMap` again, if it is still
 * exactly as made: no boxes, nothing in its trash, still under `name`.
 * Never the last map (LinkKit always keeps one). True when it was deleted.
 */
export function deleteEmptyWhiteboardMap(id: string, name: string): boolean {
  const read = peekMap(id as MapId, newPageSize());
  if (read.status !== "ok") return false;
  const { map } = read;
  if (Object.keys(map.nodes).length > 0 || map.trash.length > 0 || map.name !== name || map.linkedBoard) return false;
  if (peekMapList().length <= 1) return false;
  if (useMapStore.getState().map.id === id) {
    closeOpenMap();
    cancelSave();
  }
  deleteStoredMap(id as MapId);
  return true;
}

/**
 * "Add map view" on a board widget: a new map linked to BoardKit board
 * `boardId`, as LinkKit's "Map from a BoardKit board…" makes one (named
 * after the board, its lists and cards as boxes), stored at once. Nothing
 * is opened, and nothing is written in BoardKit. Why not, as text, when
 * the board can't have one (it has one already, say) or storage is full.
 */
export function createLinkedWhiteboardMap(boardId: string): { readonly id: string } | { readonly refused: string } {
  const choice = boardChoices().find((c) => c.id === boardId);
  const read = loadBoard(boardId);
  if (!choice || choice.reason || read.status !== "ok") return { refused: choice?.reason ?? "That board is no longer in BoardKit." };
  const { map: blank } = createTree(createMapId(), choice.name, newPageSize());
  const { map } = mapFromBoard(blank, boardId, choice.name, read.record.board);
  saveMap(map);
  if (useSaveHealth.getState().failing.includes(mapKey(map.id))) {
    deleteStoredMap(map.id);
    return { refused: STORAGE_FULL };
  }
  return { id: map.id };
}

/**
 * "Unlink map" on a board widget: the linked map becomes an ordinary map
 * with its own copy (LinkKit's "Unlink from BoardKit"); the board stays in
 * BoardKit as it is. Returns the map's stored record from before, to put
 * back for an undo (`restoreWhiteboardMapRecord`), or `null` when there
 * was nothing to unlink.
 */
export function unlinkWhiteboardMap(id: string): string | null {
  const before = localStorage.getItem(mapKey(id as MapId));
  if (before === null) return null;
  const wasOpen = useMapStore.getState().map.id === id;
  if (!openWhiteboardMap(id) || !useMapStore.getState().map.linkedBoard) {
    if (!wasOpen && useMapStore.getState().map.id === id) closeOpenMap();
    return null;
  }
  useMapStore.getState().unlinkFromBoard();
  if (!wasOpen) closeOpenMap();
  return before;
}

/**
 * A stored map, its latest edit included: what the gauntlet whiteboard
 * keeps of a copy it made (its speed session Part 6), to tell whether the
 * copy was changed and to put it back (a redo). `null` when it is not
 * stored or in the trash.
 */
export function readWhiteboardMap(id: string): LinkMap | null {
  if (useMapStore.getState().map.id === id) flushSave();
  const read = peekMap(id as MapId, newPageSize());
  return read.status === "ok" ? read.map : null;
}

/**
 * A copy of map `id` under a new id and name ("X (copy)"), as LinkKit's own
 * "Duplicate" makes one (its trash left behind), stored at once so LinkKit
 * lists it: a map widget copied on the whiteboard. `linkedBoard`: the copy
 * is linked to that board (a copy of the original's board: a linked pair
 * copied as a new pair). `null` when it could not be read or stored.
 */
export function copyWhiteboardMap(id: string, linkedBoard?: string): { readonly id: string; readonly name: string } | null {
  const from = readWhiteboardMap(id);
  if (!from) return null;
  let copy = duplicateMap(from, createMapId(), copyName(from.name, peekMapList()));
  if (linkedBoard) {
    // A linked tree's top box is its board's name: the copy's is the new
    // board's ("X (copy)"), or saving it would rename that board back.
    const name = boardChoices().find((c) => c.id === linkedBoard)?.name;
    const root = from.linkedBoard as NodeId | undefined;
    const nodes = name && root && copy.nodes[root] ? { ...copy.nodes, [root]: { ...copy.nodes[root], name } } : copy.nodes;
    copy = { ...copy, name: name ?? copy.name, nodes, linkedBoard };
  }
  return writeWhiteboardMap(copy) ? { id: copy.id, name: copy.name } : null;
}

/** Stores `map` as it is (one `readWhiteboardMap` gave), listed: a copy put
    back. False when it could not be stored. */
export function writeWhiteboardMap(map: LinkMap): boolean {
  saveMap(map);
  if (useSaveHealth.getState().failing.includes(mapKey(map.id))) {
    deleteStoredMap(map.id);
    return false;
  }
  return true;
}

/** Deletes map `id` for good (a copy the whiteboard made, its copy undone).
    Never the last map. True when it was deleted. */
export function deleteWhiteboardMap(id: string): boolean {
  if (localStorage.getItem(mapKey(id as MapId)) === null || peekMapList().length <= 1) return false;
  if (useMapStore.getState().map.id === id) {
    closeOpenMap();
    cancelSave();
  }
  deleteStoredMap(id as MapId);
  return true;
}

/** Puts a map's stored record back as it was (`unlinkWhiteboardMap`'s
    undo), as another tab's write would. */
export function restoreWhiteboardMapRecord(id: string, record: string): void {
  if (useMapStore.getState().map.id === id) closeOpenMap();
  const key = mapKey(id as MapId);
  localStorage.setItem(key, record);
  takeStoredElsewhere(key, false);
  wroteHere(key);
}

/** Renames a map, as its name field in LinkKit's header does. */
export function renameWhiteboardMap(id: string, name: string): void {
  const open = useMapStore.getState();
  if (open.map.id === id) {
    open.renameMap(name);
    return;
  }
  openWhiteboardMap(id);
  useMapStore.getState().renameMap(name);
  closeOpenMap();
}

/**
 * Opens map `id` in LinkKit's store for editing (as LinkKit's map menu
 * does, which writes nothing), keeping the history of the map open before
 * it. False when the map isn't there (nothing is changed then).
 */
export function openWhiteboardMap(id: string): boolean {
  const s = useMapStore.getState();
  if (s.map.id === id && !s.needsTidy) return true;
  if (peekMap(id as MapId, newPageSize()).status !== "ok") return false;
  s.switchMap(id as MapId);
  const opened = useMapStore.getState().map.id === id;
  if (opened) setEmbedStatus("ok");
  return opened;
}

/**
 * For "new map, start typing": opens map `id` for editing
 * (`openWhiteboardMap`) and, when it is a free map with no boxes yet, adds
 * its first box with the name open for typing, so the first key typed is
 * its name. Call it in the gesture that starts editing; the name field
 * takes the focus as soon as the map is drawn with `editing`.
 * `opened`: whether the map is there and open. `boxId`: the new box, or
 * `null` when none was added (the map has boxes already, or is a decision
 * tree, flowchart or bracket, which start with their own first box).
 */
export function openWhiteboardMapWithFirstBox(id: string): { readonly opened: boolean; readonly boxId: string | null } {
  if (!openWhiteboardMap(id)) return { opened: false, boxId: null };
  const s = useMapStore.getState();
  if (s.map.kind !== "connections" || Object.keys(s.map.nodes).length > 0) return { opened: true, boxId: null };
  // The page's top-left corner, clear of its edges: the map's whiteboard
  // shift stays as it is.
  const { size, edge } = WHITEBOARD_ADD;
  return { opened: true, boxId: s.addBox({ x: edge + size.width / 2, y: edge + size.height / 2 }) };
}

/**
 * Where a point on the screen (client px) is on map `mapId`'s page, in the
 * map's own units, read from the map as it is drawn now (shown or being
 * edited; the whiteboard's zoom is allowed for). `null` when that map
 * isn't drawn.
 */
export function whiteboardMapPagePoint(mapId: string, clientX: number, clientY: number): Point | null {
  const page = drawnPage(mapId);
  if (!page || page.offsetWidth === 0) return null;
  const box = page.getBoundingClientRect();
  const scale = box.width / page.offsetWidth;
  return { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
}

/** Map `mapId`'s page as drawn (`WhiteboardMap` marks it with the id). */
function drawnPage(mapId: string): HTMLElement | null {
  if (typeof document === "undefined" || !/^[\w:-]+$/.test(mapId)) return null;
  return document.querySelector<HTMLElement>(`[data-linkkit-map][data-map-id="${mapId}"] [${MAP_PAGE_ATTRIBUTE}]`);
}

/**
 * For "click where the box should go, start typing", in ONE gesture, on a
 * map that is not being edited yet: opens map `mapId` for editing and adds
 * a box at `at` (the map's page units, see `whiteboardMapPagePoint`), or
 * at the nearest spot that overlaps no box, with its name open for typing.
 * `sizes`: the boxes' drawn sizes, when known (a typical box otherwise).
 * A spot left of or above the page's corner moves everything else right
 * and down instead (the map's shift, as a box dragged there does). The new
 * box's id, or `null` when nothing was added: the map isn't there, or is a
 * decision tree, flowchart or bracket (`useWhiteboardMapAdding` says how
 * those take boxes). The map is open for editing either way, if it is there.
 */
export function addWhiteboardMapBox(mapId: string, at: Point, sizes: ReadonlyMap<NodeId, Size> = new Map()): string | null {
  if (!openWhiteboardMap(mapId)) return null;
  const s = useMapStore.getState();
  if (s.map.kind !== "connections") return null;
  return s.addBoxNear(at, sizes, WHITEBOARD_ADD);
}

/**
 * The same from a point on the screen (client px, a click or double-click
 * on the map's widget or anywhere on the whiteboard's page): the point is
 * read against the map as it is drawn now, before it opens for editing.
 * `null` also when the map isn't drawn.
 */
export function addWhiteboardMapBoxAtScreenPoint(mapId: string, clientX: number, clientY: number): string | null {
  const at = whiteboardMapPagePoint(mapId, clientX, clientY);
  const page = drawnPage(mapId);
  if (!at || !page) return null;
  return addWhiteboardMapBox(mapId, at, boxSizes(page));
}

/** The map being edited is done with (`closeOpenMap`). */
export function closeWhiteboardMap(id: string): void {
  if (useMapStore.getState().map.id === id) closeOpenMap();
}

/**
 * The map linked to BoardKit board `boardId` (shown with it as one widget
 * on the whiteboard), or `null`. Not one in LinkKit's trash. Read from
 * LinkKit's own records only, never written.
 */
export function linkedMapOf(boardId: string): string | null {
  return linkedMaps()[boardId] ?? null;
}

/** Every board that has a linked map (not one in LinkKit's trash): board
    id -> map id. Read from LinkKit's own records only, never written. */
export function linkedMaps(): Record<string, string> {
  const links: Record<string, string> = Object.create(null);
  for (const { id } of peekMapList()) {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(mapKey(id as MapId)) ?? "null");
      const linked = typeof data === "object" && data !== null ? (data as { map?: { linkedBoard?: unknown } }).map?.linkedBoard : undefined;
      if (typeof linked === "string" && !(linked in links)) links[linked] = id;
    } catch {
      // Unreadable: not linked as far as can be told.
    }
  }
  return links;
}

/** Whether an Escape pressed while the map is edited is LinkKit's (typing
    ends, a selection or a drag is let go, a menu, panel or question
    closes), rather than the whiteboard's (editing ends). */
/**
 * A double-click at this point on the screen, anywhere on the whiteboard's
 * page, made on the map being edited (`mapId`): what a double-click on its
 * paper does there (a new box at that spot, or the nearest free one; a
 * tree says why not), even outside the map's own area. False when that map
 * isn't the one being edited, or isn't drawn yet.
 */
export function doubleClickOnWhiteboardMap(mapId: string, x: number, y: number): boolean {
  if (useMapStore.getState().map.id !== mapId) return false;
  const pane = document.querySelector('[data-linkkit-map][data-editing="true"] .react-flow__pane');
  if (!pane) return false;
  pane.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  return true;
}

/**
 * How boxes are added to map `mapId` while it is edited, for the
 * whiteboard to say so: "anywhere" (a double-click anywhere on the page),
 * "from-a-box" (tree rules: a box's + or its dot dragged out; a
 * double-click on the paper says why not), "fixed" (a bracket), or `null`
 * while that map isn't the one open. Follows the map as it changes.
 */
export function useWhiteboardMapAdding(mapId: string): "anywhere" | "from-a-box" | "fixed" | null {
  return useMapStore((s) => (s.map.id !== mapId ? null : s.map.kind === "bracket" ? "fixed" : hasTreeShape(s.map.kind) ? "from-a-box" : "anywhere"));
}

export function mapTakesEscape(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable)) return true;
  const s = useMapStore.getState();
  if (s.editing || s.selected || s.group.length > 0 || s.selectedLink || s.connecting || s.dropping || s.relinking) return true;
  if (s.notesOpen || s.confirmingDelete || s.trashWarning) return true;
  return document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"], [role="alertdialog"], [role="menu"]') !== null;
}
