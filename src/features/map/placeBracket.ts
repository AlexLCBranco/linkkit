import { layoutMap } from "../../domain/layout";
import { moveNodes, setPage } from "../../domain/map";
import { alignFor, CENTERED, layoutRoom, placeOnPage } from "../../domain/page";
import type { LinkMap, NodeId } from "../../domain/types";
import { layoutOptions, MATCH_SIZE, PAGE_MARGIN } from "./layoutConfig";

/**
 * A bracket with every match where Tidy up puts it, for one that is stored
 * before any page has drawn and measured it (a filled-in one, made or put
 * back by the gauntlet whiteboard). All matches are one size, so this is
 * the same layout the page makes.
 */
export function placeBracket(map: LinkMap): LinkMap {
  const sizes = new Map((Object.keys(map.nodes) as NodeId[]).map((id) => [id, MATCH_SIZE]));
  const layout = layoutMap(map, sizes, layoutOptions(map.arrowLength, map.direction, new Map(), map.kind));
  // A bracket is laid out in just the room it needs, whatever the window.
  const { positions, page } = placeOnPage(layout, layoutRoom(map.kind, map.page), PAGE_MARGIN, alignFor(map.kind, CENTERED));
  return setPage(moveNodes(map, positions), page);
}
