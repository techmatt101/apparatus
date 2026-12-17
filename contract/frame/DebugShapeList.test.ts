import { describe, expect, it } from 'vitest';
import { DEBUG_SHAPE_STRIDE, DebugShapeAt, DebugShapeKind, DebugShapeList } from './DebugShapeList';

describe('DebugShapeList', () => {
    it('keeps each shape with the colour and alpha it was said in', () => {
        const debug = new DebugShapeList();
        debug.use(0x00ff00, 0.5).line(1, 2, 3, 4);
        debug.box(5, 6, 7, 8);
        debug.use(0xff0000).cone(1, 1, 10, 0, 1);
        expect(debug.count).toBe(3);
        expect([debug.numberAt(0, DebugShapeAt.KIND), debug.numberAt(0, DebugShapeAt.COLOUR), debug.numberAt(0, DebugShapeAt.ALPHA), debug.numberAt(0, DebugShapeAt.D)])
            .toEqual([DebugShapeKind.LINE, 0x00ff00, 0.5, 4]);
        expect(debug.numberAt(1, DebugShapeAt.ALPHA)).toBe(0.5);
        expect([debug.numberAt(2, DebugShapeAt.KIND), debug.numberAt(2, DebugShapeAt.COLOUR), debug.numberAt(2, DebugShapeAt.ALPHA), debug.numberAt(2, DebugShapeAt.E)])
            .toEqual([DebugShapeKind.CONE, 0xff0000, 1, 1]);
    });

    it('keeps the words of a label beside its numbers', () => {
        const debug = new DebugShapeList();
        debug.label(3, 4, 'searching');
        expect(debug.numberAt(0, DebugShapeAt.KIND)).toBe(DebugShapeKind.LABEL);
        expect(debug.labels[debug.numberAt(0, DebugShapeAt.C)]).toBe('searching');
    });

    it('grows as shapes are said, and starts again empty and white on clear', () => {
        const debug = new DebugShapeList();
        const first = debug.numbers.length / DEBUG_SHAPE_STRIDE;
        debug.use(0x123456, 0.25);
        for (let i = 0; i <= first; i++) debug.dot(i, i, 1);
        expect(debug.count).toBe(first + 1);
        expect(debug.numberAt(first, DebugShapeAt.A)).toBe(first);
        debug.label(0, 0, 'x');
        debug.clear();
        expect([debug.count, debug.labels.length, debug.colour, debug.alpha]).toEqual([0, 0, 0xffffff, 1]);
    });
});
