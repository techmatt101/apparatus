import { IVector } from '../../contract/world/IVector';

/** Cells either side of 0 a key has room for: about 1.5 million pixels each way at 96-pixel cells. */
const CELL_RANGE : i32 = 1 << 14;
const ROW_BITS : i32 = 15;

/** A box by its middle and half sizes, like a collision shape. */
export interface HashBounds {
    readonly pos : IVector;
    readonly halfWidth : number;
    readonly halfHeight : number;
}

/** One number for a cell, small enough to stay a small integer (so it never allocates as a key). */
function cellKey(column : number, row : number) : number {
    return f64(((i32(column) + CELL_RANGE) << ROW_BITS) | (i32(row) + CELL_RANGE));
}

/**
 * One grid cell. It keeps its array from frame to frame and counts what's in it, rather than
 * emptying the array (setting an array's length to 0 throws away its storage, to be grown again).
 */
class Cell<T> {
    items : T[] = [];
    count : i32 = 0;
}

/**
 * Buckets things by the grid cells their boxes cover, to find what's near a box quickly. It's
 * cleared and refilled every frame, so it allocates nothing in a normal frame: cells keep their
 * arrays between frames, keys are numbers and the loops take no closures.
 */
/** Visits what a SpatialHash query finds: a small named class beside the one asking. */
export abstract class HashVisitor<T> {
    abstract visit(item : T) : void;
}

export class SpatialHash<T> {
    private cellSize : number;
    private cells : Map<number, Cell<T>> = new Map<number, Cell<T>>();
    /** The cells with something in them this time round, to empty on the next clear. */
    private filled : Cell<T>[] = [];
    private filledCount : i32 = 0;
    /** What the current query has already visited (a query only ever finds a few things). */
    private seen : T[] = [];
    private seenCount : i32 = 0;

    constructor(cellSize : number) {
        this.cellSize = cellSize;
    }

    clear() : void {
        const filled = this.filled;
        for (let i = 0; i < this.filledCount; i++) filled[i].count = 0;
        this.filledCount = 0;
    }

    insert(item : T, minX : number, minY : number, maxX : number, maxY : number) : void {
        const size = this.cellSize;
        this.insertCells(item, Math.floor(minX / size), Math.floor(minY / size), Math.floor(maxX / size), Math.floor(maxY / size));
    }

    /**
     * Like insert, but for a box given as an object. Handing over the box rather than four sums
     * matters every frame: a fractional number passed into a function the engine hasn't inlined
     * gets boxed, which was most of what the collisions allocated.
     */
    insertBounds(item : T, bounds : HashBounds) : void {
        const size = this.cellSize;
        const x = bounds.pos.x;
        const y = bounds.pos.y;
        const halfWidth = bounds.halfWidth, halfHeight = bounds.halfHeight;
        this.insertCells(item, Math.floor((x - halfWidth) / size), Math.floor((y - halfHeight) / size), Math.floor((x + halfWidth) / size), Math.floor((y + halfHeight) / size));
    }

    /** Visits each thing whose box shares a cell with this one, once. (See insertBounds for why it takes an object.) */
    queryBounds(bounds : HashBounds, visitor : HashVisitor<T>) : void {
        const size = this.cellSize;
        const x = bounds.pos.x;
        const y = bounds.pos.y;
        const halfWidth = bounds.halfWidth, halfHeight = bounds.halfHeight;
        this.queryCells(Math.floor((x - halfWidth) / size), Math.floor((y - halfHeight) / size), Math.floor((x + halfWidth) / size), Math.floor((y + halfHeight) / size), visitor);
    }

    private insertCells(item : T, firstColumn : number, firstRow : number, lastColumn : number, lastRow : number) : void {
        const cells = this.cells;
        for (let row = firstRow; row <= lastRow; row++) {
            for (let column = firstColumn; column <= lastColumn; column++) {
                const key = cellKey(column, row);
                let cell : Cell<T>;
                if (cells.has(key)) {
                    cell = cells.get(key)!;
                } else {
                    cell = new Cell<T>();
                    cells.set(key, cell);
                }
                if (cell.count === 0) this.filled[this.filledCount++] = cell;
                cell.items[cell.count++] = item;
            }
        }
    }

    /** Visits each thing whose box shares a cell with this one, once. */
    query(minX : number, minY : number, maxX : number, maxY : number, visitor : HashVisitor<T>) : void {
        const size = this.cellSize;
        this.queryCells(Math.floor(minX / size), Math.floor(minY / size), Math.floor(maxX / size), Math.floor(maxY / size), visitor);
    }

    private queryCells(firstColumn : number, firstRow : number, lastColumn : number, lastRow : number, visitor : HashVisitor<T>) : void {
        const cells = this.cells;
        const seen = this.seen;
        this.seenCount = 0;
        const isOneCell = firstColumn === lastColumn && firstRow === lastRow;
        for (let row = firstRow; row <= lastRow; row++) {
            for (let column = firstColumn; column <= lastColumn; column++) {
                const key = cellKey(column, row);
                if (!cells.has(key)) continue;
                const cell = cells.get(key)!;
                const items = cell.items;
                for (let i = 0; i < cell.count; i++) {
                    const item = items[i];
                    // Anything spanning several cells is in each of them: visit it the once.
                    if (!isOneCell) {
                        if (this.hasSeen(item)) continue;
                        seen[this.seenCount++] = item;
                    }
                    visitor.visit(item);
                }
            }
        }
        this.seenCount = 0;
    }

    private hasSeen(item : T) : boolean {
        const seen = this.seen;
        for (let i = 0; i < this.seenCount; i++) {
            if (seen[i] === item) return true;
        }
        return false;
    }
}
