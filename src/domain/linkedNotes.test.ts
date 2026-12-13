import { describe, expect, it } from "vitest";

import type { BoardContent } from "./boardRecord";
import { boardToTree, linkedTree, noteHome, treeToBoard, unlinked, viewOf, withHeldNotes, EMPTY_BOARD } from "./bridge";
import { asNodeId } from "./ids";
import { deleteNodes, resolveNoteClash, setNodeNotes } from "./map";
import { readMap, serializeMap, serializeStored } from "./persistence";
import { buildTree } from "./testMaps";
import type { LinkMap } from "./types";

const id = asNodeId;
const PAGE = { width: 800, height: 600 };

/** start s -> lists l, m -> cards c (in l), d (in m). Linked to board "s". */
function linked(): LinkMap {
  const tree = buildTree("s", ["l", "m", "c", "d"], [["s", "l"], ["s", "m"], ["l", "c"], ["m", "d"]]);
  return { ...tree, linkedBoard: "s" };
}

function boardOf(map: LinkMap, board: BoardContent = EMPTY_BOARD): BoardContent {
  const written = treeToBoard(board, map, 7);
  if (!written.ok) throw new Error("refused");
  return written.board;
}

const withPregame = (board: BoardContent, card: string, text: string | undefined): BoardContent => {
  const { description: _, ...rest } = board.cards[card];
  return { ...board, cards: { ...board.cards, [card]: text === undefined ? rest : { ...rest, description: text } } };
};

/** The map a stored copy and the board make (what LinkKit opens). */
const opened = (copy: LinkMap, board: BoardContent) => linkedTree(copy, "S", board).map;

describe("notes in a map linked to BoardKit (plan B)", () => {
  it("know where they live: a card's in BoardKit, the start's and lists' in LinkKit", () => {
    const map = linked();
    expect([noteHome(map, id("s")), noteHome(map, id("l")), noteHome(map, id("c"))]).toEqual(["linkkit", "linkkit", "card"]);
    expect(noteHome(unlinked(map), id("c"))).toBe("map");
  });

  it("sync a card's note with its pregame thots both ways, clearing included", () => {
    const map = opened(linked(), boardOf(linked()));
    expect(map.cardNotesShared).toBe(true);
    // Typed in LinkKit: written to the card.
    const typed = setNodeNotes(map, id("c"), "from LinkKit");
    const board = boardOf(typed);
    expect(board.cards.c.description).toBe("from LinkKit");
    // Changed in BoardKit: the box follows, and that is no clash.
    const edited = opened(typed, withPregame(board, "c", "from BoardKit"));
    expect(edited.nodes[id("c")].notes).toBe("from BoardKit");
    expect(edited.noteClashes).toBeUndefined();
    // Emptied in LinkKit: the pregame thots go.
    expect(boardOf(setNodeNotes(edited, id("c"), ""), board).cards.c).not.toHaveProperty("description");
  });

  it("from a map saved before notes were shared: one side empty takes the other, nothing overwritten", () => {
    const board = boardOf(linked());
    const old = setNodeNotes(linked(), id("c"), "LinkKit text"); // no cardNotesShared: LinkKit's own
    const map = opened(old, board);
    expect(map.nodes[id("c")].notes).toBe("LinkKit text");
    expect(boardOf(map, board).cards.c.description).toBe("LinkKit text");
    expect(map.noteClashes).toBeUndefined();
    // BoardKit has text, LinkKit none: BoardKit's.
    expect(opened(linked(), withPregame(board, "c", "BoardKit text")).nodes[id("c")].notes).toBe("BoardKit text");
  });

  it("from a map saved before: two different texts are a clash, both kept until picked", () => {
    const board = withPregame(boardOf(linked()), "c", "BoardKit text");
    const map = opened(setNodeNotes(linked(), id("c"), "LinkKit text"), board);
    expect(map.nodes[id("c")].notes).toBe("BoardKit text");
    expect(map.noteClashes).toEqual({ c: "LinkKit text" });
    // Saving writes nothing over BoardKit's text, and keeps the clash.
    expect(boardOf(map, board).cards.c.description).toBe("BoardKit text");
    const again = opened(map, boardOf(map, board));
    expect(again.noteClashes).toEqual({ c: "LinkKit text" });
    // And through the stored record.
    const read = readMap(JSON.parse(JSON.stringify(serializeStored(again, 2))), PAGE);
    expect(read.status === "ok" && read.map.noteClashes).toEqual({ c: "LinkKit text" });
    expect(read.status === "ok" && read.map.cardNotesShared).toBe(true);
  });

  it("settle a clash by the user's pick: BoardKit's, LinkKit's or both", () => {
    const board = withPregame(boardOf(linked()), "c", "BoardKit text");
    const map = opened(setNodeNotes(linked(), id("c"), "LinkKit text"), board);
    const pick = (p: "note" | "aside" | "both") => resolveNoteClash(map, id("c"), p);
    expect(pick("note").nodes[id("c")].notes).toBe("BoardKit text");
    expect(pick("aside").nodes[id("c")].notes).toBe("LinkKit text");
    expect(pick("both").nodes[id("c")].notes).toBe("BoardKit text\n\nLinkKit text");
    for (const p of ["note", "aside", "both"] as const) expect(pick(p).noteClashes).toBeUndefined();
    expect(boardOf(pick("aside"), board).cards.c.description).toBe("LinkKit text");
    const settled = pick("note");
    expect(resolveNoteClash(settled, id("c"), "aside")).toBe(settled);
  });

  it("keep a list's note while the list waits in BoardKit's trash, deleted in either app", () => {
    let map = opened(linked(), boardOf(linked()));
    map = setNodeNotes(map, id("m"), "list note");
    const board = boardOf(map);
    // Deleted in LinkKit: the list (and its card) go to BoardKit's trash.
    const gone = withHeldNotes(map, deleteNodes(map, [id("m"), id("d")]));
    expect(gone.heldNotes).toEqual({ m: "list note" });
    const trashed = boardOf(gone, board);
    const away = opened(gone, trashed);
    expect(away.heldNotes).toEqual({ m: "list note" });
    // Restored in BoardKit: the note comes back with it.
    const restored: BoardContent = { ...trashed, listOrder: [...trashed.listOrder, "m"], trashedLists: [] };
    const back = opened(away, restored);
    expect(back.nodes[id("m")].notes).toBe("list note");
    expect(back.heldNotes).toBeUndefined();
    // Deleted in BoardKit instead: held from the copy LinkKit had.
    const inBoardkit: BoardContent = { ...board, listOrder: ["l"], trashedLists: [{ listId: "m", deletedAt: 1 }] };
    expect(opened(map, inBoardkit).heldNotes).toEqual({ m: "list note" });
    // Erased for good from BoardKit's trash: nothing left to hold it for.
    const erased: BoardContent = { ...inBoardkit, trashedLists: [] };
    expect(opened(opened(map, inBoardkit), erased).heldNotes).toBeUndefined();
  });

  it("leave linked-only fields behind when unlinked, and out of exported files", () => {
    const map = { ...opened(linked(), boardOf(linked())), heldNotes: { m: "x" } } as LinkMap;
    expect(unlinked(map)).not.toHaveProperty("heldNotes");
    expect(unlinked(map)).not.toHaveProperty("cardNotesShared");
    const exported = serializeMap(map).map as unknown as Record<string, unknown>;
    expect(exported.heldNotes).toBeUndefined();
    expect(exported.cardNotesShared).toBeUndefined();
  });

  it("of an unlinked tree's lists come along when it is linked, in LinkKit only", () => {
    const tree = setNodeNotes(buildTree("s", ["l"], [["s", "l"]]), id("l"), "mine");
    const { map } = boardToTree("s", "S", boardOf({ ...tree, linkedBoard: "s" }), viewOf(tree));
    expect(map.nodes[id("l")].notes).toBe("mine");
  });
});
