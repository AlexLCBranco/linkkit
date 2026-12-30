// First, before anything loads the map store (see prepare.ts).
import "./prepare";

import { initAutoSave } from "../../store/autoSave";
import { initOtherTabs } from "../../store/mapStore";

/**
 * What the gauntlet whiteboard imports from LinkKit: a map as a whiteboard
 * object, drawn and edited by LinkKit's own components. See
 * `WhiteboardMap.tsx`. Its edits save as in LinkKit, and it follows other
 * tabs' saves; automatic backups stay LinkKit's own (the whiteboard has
 * its own, of everything).
 */
initAutoSave();
initOtherTabs();

export { WhiteboardMap, type WhiteboardMapProps } from "./WhiteboardMap";
export { MapParts } from "./MapParts";
export { onMapHistory, redoMap, undoMap } from "./history";
export { copyWhiteboardMap, deleteWhiteboardMap, readWhiteboardMap, writeWhiteboardMap } from "./maps";
export { closeWhiteboardMap, createLinkedWhiteboardMap, createWhiteboardMap, doubleClickOnWhiteboardMap, restoreWhiteboardMapRecord, unlinkWhiteboardMap, deleteEmptyWhiteboardMap, linkedMapOf, linkedMaps, mapTakesEscape, openWhiteboardMap, renameWhiteboardMap, useWhiteboardMapAdding, whiteboardMaps } from "./maps";
// A bracket filled in from a list: the NBA playoffs, a cup (LK-3).
export { createFilledWhiteboardBracket, resetFilledWhiteboardBracket } from "./maps";
export type { FilledBracket, FilledMatch, FilledRound, FilledSlot, FilledTeam } from "../../domain/filledBracket";
// Making a map fast (v0.0.115): a new map's first box, and a box at a point,
// each with its name open in the gesture that starts editing.
export { addWhiteboardMapBox, addWhiteboardMapBoxAtScreenPoint, openWhiteboardMapWithFirstBox, whiteboardMapPagePoint } from "./maps";
export { keyStoredElsewhere, onKeyChanged, onWroteHere } from "./bridge";
export { setWhiteboardBoxUrl, whiteboardBoxUrl } from "./links";
export { flushSave as flushMap } from "../../store/saveQueue";
export type { PageRect } from "../../domain/page";
