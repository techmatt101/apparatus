import { Random, hashCoords4 } from '../../contract/math/random';
import { ChunkEdge, EdgeOpening } from '../../contract/world/chunk';
import { CHUNK_TILES } from '../../contract/world/constants';
import { HORIZONTAL_EDGE, VERTICAL_EDGE } from './chunkGraph';

/**
 * The edge between two neighbouring chunks, named the same from either side: its orientation (HORIZONTAL_EDGE along a
 * chunk's top, VERTICAL_EDGE down its left) and the chunk whose top or left it is. What a world made chunk by chunk rolls
 * an edge's opening from, so both chunks agree on it without seeing each other.
 */
export class SharedEdge {
    orientation : number = 0;
    cx : number = 0;
    cy : number = 0;
}

/** How a shared edge opens: the chance it does, its width (in tiles, inclusive) and how far it keeps from the corners. */
export class EdgeOpeningRule {
    chance : number = 0;
    minWidth : number = 0;
    maxWidth : number = 0;
    margin : number = 0;
}

/** The shared edge on `edge` of the chunk at (cx, cy). */
export function sharedEdgeOf(edge : ChunkEdge, cx : number, cy : number) : SharedEdge {
    const shared = new SharedEdge();
    shared.orientation = edge === ChunkEdge.TOP || edge === ChunkEdge.BOTTOM ? HORIZONTAL_EDGE : VERTICAL_EDGE;
    shared.cx = edge === ChunkEdge.RIGHT ? cx + 1 : cx;
    shared.cy = edge === ChunkEdge.BOTTOM ? cy + 1 : cy;
    return shared;
}

/** Whether a shared edge runs along a chunk's top (and bottom). */
export function isHorizontalEdge(edge : SharedEdge) : boolean {
    return edge.orientation === HORIZONTAL_EDGE;
}

/** The random stream an edge's opening is rolled from: the seed, the orientation and the edge, hashed. */
export function edgeRandom(seed : i32, edge : SharedEdge) : Random {
    return new Random(hashCoords4(seed, i32(edge.orientation), i32(edge.cx), i32(edge.cy)));
}

/** An opening for an edge by `rule` (one more roll for its width and one for its start), or null if it stays shut and needn't open. */
export function rollEdgeOpening(random : Random, rule : EdgeOpeningRule, mustOpen : boolean) : EdgeOpening | null {
    const isOpen = random.next() < rule.chance;
    if (!isOpen && !mustOpen) return null;
    const opening = new EdgeOpening();
    opening.width = random.int(rule.minWidth, rule.maxWidth);
    opening.start = random.int(rule.margin, CHUNK_TILES - rule.margin - opening.width);
    return opening;
}
