import { CHUNK_TILES, LAST_TILE, tileIndex } from '../../contract/world/constants';
import { ChunkEdge, ChunkOpenings, EdgeOpening, TilePoint, FloorTest } from '../../contract/world/chunk';

export const INNER_MIN : number = 1;
export const INNER_MAX : number = LAST_TILE - 1;

export const SIDES : readonly ChunkEdge[] = [ChunkEdge.TOP, ChunkEdge.BOTTOM, ChunkEdge.LEFT, ChunkEdge.RIGHT];

export function covers(opening : EdgeOpening | null, position : number) : boolean {
    if (opening === null) return false;
    const along = opening.along;
    if (along !== null) return along.includes(position);
    return position >= opening.start && position < opening.start + opening.width;
}

export function clamp(value : number, min : number, max : number) : number {
    return Math.min(Math.max(value, min), max);
}

export class FloorPlan implements FloorTest {
    floor : Uint8Array = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    /**
     * The way through the chunk, by tile, once marked (see startSpine): the way through even where a
     * room stands over it, so nothing that shapes a room need ever come near it.
     */
    spine : Uint8Array | null = null;
    private isMarkingSpine : boolean = false;
    private openings : ChunkOpenings;

    constructor(openings : ChunkOpenings) {
        this.openings = openings;
    }

    carveInterior(x0 : number, y0 : number, x1 : number, y1 : number) : void {
        const left = clamp(Math.min(x0, x1), INNER_MIN, INNER_MAX);
        const right = clamp(Math.max(x0, x1), INNER_MIN, INNER_MAX);
        const top = clamp(Math.min(y0, y1), INNER_MIN, INNER_MAX);
        const bottom = clamp(Math.max(y0, y1), INNER_MIN, INNER_MAX);
        for (let y = top; y <= bottom; y++) {
            for (let x = left; x <= right; x++) {
                this.floor[tileIndex(x, y)] = 1;
                if (this.isMarkingSpine) this.spine![tileIndex(x, y)] = 1;
            }
        }
    }

    /** Takes note of everything carved between these two as the spine. */
    startSpine() : void {
        this.spine = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
        this.isMarkingSpine = true;
    }

    finishSpine() : void {
        this.isMarkingSpine = false;
    }

    carveCorridor(from : TilePoint, to : TilePoint, width : number, verticalFirst : boolean) : void {
        const cornerX = verticalFirst ? from.x : to.x, cornerY = verticalFirst ? to.y : from.y;
        this.carveInterior(from.x, from.y, cornerX + width - 1, cornerY + width - 1);
        this.carveInterior(cornerX, cornerY, to.x + width - 1, to.y + width - 1);
    }

    carveBorderOpening(opening : EdgeOpening, isHorizontalEdge : boolean, borderIndex : number) : void {
        for (let i = opening.start; i < opening.start + opening.width; i++) {
            if (!covers(opening, i)) continue;
            const index = isHorizontalEdge ? tileIndex(i, borderIndex) : tileIndex(borderIndex, i);
            this.floor[index] = 1;
        }
    }

    isFloor(x : number, y : number) : boolean {
        const insideX = x >= 0 && x <= LAST_TILE;
        const insideY = y >= 0 && y <= LAST_TILE;
        if (insideX && insideY) {
            return this.floor[tileIndex(x, y)] === 1;
        }
        if (y < 0) return insideX && covers(this.openings.top, x);
        if (y > LAST_TILE) return insideX && covers(this.openings.bottom, x);
        if (x < 0) return covers(this.openings.left, y);
        return covers(this.openings.right, y);
    }
}
