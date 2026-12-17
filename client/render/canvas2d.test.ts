import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { context2d, createCanvas, MAX_SPARE_BYTES, MAX_SPARE_BYTES_PER_SIZE, MAX_SPARE_PER_SIZE, PICTURE_CONTEXT, releaseCanvas, settle, spareCanvasBytes } from './canvas2d';

/**
 * Stands in for a browser canvas: setting its width or height wipes its pixels and gives it a
 * fresh context, as a real one does.
 */
class FakeCanvas {
    isDrawnOn = false;
    #width = 0;
    #height = 0;
    #context = this.#freshContext();

    get width() {
        return this.#width;
    }

    set width(value : number) {
        this.#width = value;
        this.#wipe();
    }

    get height() {
        return this.#height;
    }

    set height(value : number) {
        this.#height = value;
        this.#wipe();
    }

    getContext() {
        return this.#context;
    }

    #wipe() {
        this.isDrawnOn = false;
        this.#context = this.#freshContext();
    }

    #freshContext() {
        return {
            fillStyle: '#000000',
            fillRect: () => {
                this.isDrawnOn = true;
            },
        };
    }
}

let made : number;

beforeEach(() => {
    made = 0;
    vi.stubGlobal('document', {
        createElement: () => {
            made++;
            return new FakeCanvas();
        },
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

// The pool lives for the whole file, so each test uses a size of its own.
describe('the canvas pool', () => {
    it('reuses a handed back canvas of the same size, blank and with a fresh context', () => {
        const canvas = createCanvas(101, 50);
        const ctx = context2d(canvas);
        ctx.fillStyle = 'red';
        ctx.fillRect(0, 0, 10, 10);
        releaseCanvas(canvas);

        const reused = createCanvas(101, 50);
        expect(reused).toBe(canvas);
        expect(made).toBe(1);
        expect((reused as unknown as FakeCanvas).isDrawnOn).toBe(false);
        expect(context2d(reused).fillStyle).toBe('#000000');
        expect([reused.width, reused.height]).toEqual([101, 50]);
    });

    it('rounds sizes up the same way when reusing', () => {
        const canvas = createCanvas(102.4, 50);
        releaseCanvas(canvas);
        expect(createCanvas(102.9, 50)).toBe(canvas);
    });

    it('makes a new canvas for a different size', () => {
        const canvas = createCanvas(103, 50);
        releaseCanvas(canvas);
        expect(createCanvas(50, 103)).not.toBe(canvas);
        expect(createCanvas(104, 50)).not.toBe(canvas);
        expect(made).toBe(3);
    });

    it('hands a canvas out only once, however many times it was handed back', () => {
        const canvas = createCanvas(105, 50);
        releaseCanvas(canvas);
        releaseCanvas(canvas);
        expect(createCanvas(105, 50)).toBe(canvas);
        expect(createCanvas(105, 50)).not.toBe(canvas);
    });

    it('empties spares beyond the cap rather than keeping them', () => {
        const canvases = Array.from({ length: MAX_SPARE_PER_SIZE + 1 }, () => createCanvas(106, 50));
        for (const canvas of canvases) releaseCanvas(canvas);
        const extra = canvases[MAX_SPARE_PER_SIZE];
        expect([extra.width, extra.height]).toEqual([0, 0]);

        made = 0;
        const reused = Array.from({ length: MAX_SPARE_PER_SIZE }, () => createCanvas(106, 50));
        expect(made).toBe(0);
        expect(new Set(reused)).toEqual(new Set(canvases.slice(0, MAX_SPARE_PER_SIZE)));
        expect(createCanvas(106, 50)).not.toBe(extra);
        expect(made).toBe(1);
    });

    it('keeps only as many big spares as fit in the bytes allowed, and always one', () => {
        // A floor's size: 7 MB, so one is kept and the rest emptied.
        const floors = Array.from({ length: 3 }, () => createCanvas(1344, 1344));
        expect(1344 * 1344 * 4).toBeGreaterThan(MAX_SPARE_BYTES_PER_SIZE);
        for (const canvas of floors) releaseCanvas(canvas);
        expect(floors.map((canvas) => canvas.width)).toEqual([1344, 0, 0]);
        // An eighth of the bytes allowed each: eight kept.
        expect(256 * 256 * 4 * 8).toBe(MAX_SPARE_BYTES_PER_SIZE);
        const eighths = Array.from({ length: 10 }, () => createCanvas(256, 256));
        for (const canvas of eighths) releaseCanvas(canvas);
        expect(eighths.filter((canvas) => canvas.width > 0)).toHaveLength(8);
    });

    it('does not keep an emptied canvas, even if it is handed back again', () => {
        const canvases = Array.from({ length: MAX_SPARE_PER_SIZE + 1 }, () => createCanvas(107, 50));
        for (const canvas of canvases) releaseCanvas(canvas);
        const emptied = canvases[MAX_SPARE_PER_SIZE];
        releaseCanvas(emptied);
        expect(createCanvas(0, 0)).not.toBe(emptied);
    });

    it('files a canvas resized before it was handed back under its new size', () => {
        const canvas = createCanvas(108, 50);
        canvas.width = 109;
        releaseCanvas(canvas);
        expect(createCanvas(108, 50)).not.toBe(canvas);
        expect(createCanvas(109, 50)).toBe(canvas);
    });

    it('keeps no more spare bytes in all than allowed, whatever their sizes', () => {
        const before = spareCanvasBytes();
        // A thousand sizes of about a quarter of a megabyte each, a canvas of each: far past the bytes allowed in all.
        const canvases = Array.from({ length: 1000 }, (_, i) => createCanvas(456 + i, 256));
        for (const canvas of canvases) releaseCanvas(canvas);
        expect(spareCanvasBytes()).toBeLessThanOrEqual(MAX_SPARE_BYTES);
        expect(spareCanvasBytes()).toBeGreaterThan(before);
        expect(canvases.at(-1)!.width).toBe(0);
        // Taking one back out makes room again.
        const kept = canvases.find((canvas) => canvas.width > 0)!;
        const bytes = spareCanvasBytes();
        expect(createCanvas(kept.width, kept.height)).toBe(kept);
        expect(spareCanvasBytes()).toBe(bytes - kept.width * kept.height * 4);
    });

    it('hands out the size asked for even if a spare was resized while it waited', () => {
        const canvas = createCanvas(110, 50);
        releaseCanvas(canvas);
        canvas.height = 7;
        const reused = createCanvas(110, 50);
        expect(reused).toBe(canvas);
        expect([reused.width, reused.height]).toEqual([110, 50]);
    });
});

describe('the canvas pool in a worker, with no page', () => {
    /** Stands in for a worker's OffscreenCanvas: made at its size, as the real one is. */
    class FakeOffscreenCanvas extends FakeCanvas {
        constructor(width : number, height : number) {
            super();
            made++;
            this.width = width;
            this.height = height;
        }
    }

    beforeEach(() => {
        vi.stubGlobal('document', undefined);
        vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
    });

    it('makes an OffscreenCanvas of the size asked for, rounded up', () => {
        const canvas = createCanvas(120.2, 30);
        expect(canvas).toBeInstanceOf(FakeOffscreenCanvas);
        expect([canvas.width, canvas.height]).toEqual([121, 30]);
    });

    it('reuses one handed back, blank, as on the page', () => {
        const canvas = createCanvas(122, 30);
        context2d(canvas).fillRect(0, 0, 1, 1);
        releaseCanvas(canvas);
        made = 0;
        const reused = createCanvas(122, 30);
        expect(reused).toBe(canvas);
        expect(made).toBe(0);
        expect((reused as unknown as FakeCanvas).isDrawnOn).toBe(false);
    });
});

describe("a picture's canvas", () => {
    /** A canvas that notes what its context was asked for with, and what was read back from it. */
    function noting() {
        const asked : unknown[] = [];
        const read : number[][] = [];
        const context = { getImageData: (x : number, y : number, width : number, height : number) => read.push([x, y, width, height]) };
        const canvas = { getContext: (type : string, settings : unknown) => {
            asked.push([type, settings]);
            return context;
        } } as unknown as HTMLCanvasElement;
        return { canvas, asked, read };
    }

    it("is kept in the CPU's memory: its context is asked for as one that's read back", () => {
        const { canvas, asked } = noting();
        context2d(canvas);
        expect(PICTURE_CONTEXT.willReadFrequently).toBe(true);
        expect(asked).toEqual([['2d', PICTURE_CONTEXT]]);
    });

    it('is painted so far, now, by reading one pixel of it back', () => {
        const { canvas, read } = noting();
        settle(canvas);
        expect(read).toEqual([[0, 0, 1, 1]]);
    });
});
