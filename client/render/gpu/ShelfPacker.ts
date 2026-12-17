/**
 * Where a box went: which page, and its top left corner there.
 */
export class PackedSpot {
    page = 0;
    x = 0;
    y = 0;
}

/** A row of a page, `height` tall from `y`, filled from the left up to `x`. */
class Shelf {
    constructor(readonly page : number, readonly y : number, readonly height : number, public x : number) {}
}

/** A shelf may take a box this much shorter than itself before a new, shorter shelf is better. */
const SHELF_WASTE = 0.7;

/**
 * Packs boxes onto square pages of `pageSize`, shelf by shelf: a box goes on the shelf it fits
 * best (the shortest one tall enough, not much too tall), or starts a new shelf under the last on
 * its page, or a new page. No box is ever taken back out on its own: a whole page is emptied
 * (`emptyPage`), or every page (`reset()`). Plain data: the atlas (`SpriteAtlas.ts`) asks it where
 * each picture goes.
 */
export class ShelfPacker {
    readonly #shelves : Shelf[] = [];
    /** How far down each page its shelves reach. */
    readonly #filled : number[] = [];

    constructor(readonly pageSize : number) {}

    /** How many pages are in use. */
    get pages() : number {
        return this.#filled.length;
    }

    /**
     * Finds room for a box `width` by `height` and says where in `spot`; false if it can never fit a page, or if it
     * would need a page more and `mayAddPage` is false. With `usable`, only the pages it says true for are looked at
     * (a page added is always usable).
     */
    place(width : number, height : number, spot : PackedSpot, mayAddPage = true, usable : readonly boolean[] | null = null) : boolean {
        const size = this.pageSize;
        if (width > size || height > size || width <= 0 || height <= 0) return false;
        let best : Shelf | null = null;
        for (let i = 0; i < this.#shelves.length; i++) {
            const shelf = this.#shelves[i];
            if (shelf.height < height || shelf.x + width > size || height < shelf.height * SHELF_WASTE) continue;
            if (usable !== null && usable[shelf.page] !== true) continue;
            if (best === null || shelf.height < best.height) best = shelf;
        }
        if (best === null) best = this.#newShelf(height, mayAddPage, usable);
        if (best === null) return false;
        spot.page = best.page;
        spot.x = best.x;
        spot.y = best.y;
        best.x += width;
        return true;
    }

    /** A shelf `height` tall under the last on the first usable page with room, or on a new page (null if that may not be added). */
    #newShelf(height : number, mayAddPage : boolean, usable : readonly boolean[] | null) : Shelf | null {
        let page = 0;
        while (page < this.#filled.length && (this.#filled[page] + height > this.pageSize || (usable !== null && usable[page] !== true))) page++;
        if (page === this.#filled.length) {
            if (!mayAddPage) return null;
            this.#filled.push(0);
        }
        const shelf = new Shelf(page, this.#filled[page], height, 0);
        this.#filled[page] += height;
        this.#shelves.push(shelf);
        return shelf;
    }

    /** One page empty again, its shelves gone: what was on it is placed afresh wherever there is room. */
    emptyPage(page : number) {
        if (page < 0 || page >= this.#filled.length) return;
        const shelves = this.#shelves;
        let kept = 0;
        for (let i = 0; i < shelves.length; i++) {
            if (shelves[i].page !== page) shelves[kept++] = shelves[i];
        }
        shelves.length = kept;
        this.#filled[page] = 0;
    }

    /** Every page empty again. */
    reset() {
        this.#shelves.length = 0;
        this.#filled.length = 0;
    }
}
