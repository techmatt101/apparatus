import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, paintOffscreen } from './canvas2d';

// A file of its own: once asked for, every canvas is offscreen for the rest of the module's life.

afterEach(() => {
    vi.unstubAllGlobals();
});

class FakeOffscreenCanvas {
    constructor(readonly width : number, readonly height : number) {}
}

describe('painting offscreen on a page (the paint check)', () => {
    it('makes canvases on the page until asked, and OffscreenCanvases from then on', () => {
        const element = { width: 0, height: 0 };
        vi.stubGlobal('document', { createElement: () => element });
        vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
        expect(createCanvas(4, 5)).toBe(element);
        paintOffscreen();
        const canvas = createCanvas(6, 7);
        expect(canvas).toBeInstanceOf(FakeOffscreenCanvas);
        expect([canvas.width, canvas.height]).toEqual([6, 7]);
    });
});
