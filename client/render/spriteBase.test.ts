import { describe, expect, it } from 'vitest';
import { measureBase } from './spriteBase';

/** RGBA pixels from rows of '#' (drawn) and '.' (empty). */
function pixels(rows : string[]) {
    const width = rows[0].length;
    const data = new Uint8ClampedArray(width * rows.length * 4);
    for (const [y, row] of rows.entries()) {
        for (const [x, cell] of [...row].entries()) {
            if (cell === '#') data[(y * width + x) * 4 + 3] = 255;
        }
    }
    return { data, width, height: rows.length };
}

describe('sprite base', () => {
    it('finds the feet above the empty space at the bottom of the texture', () => {
        const { data, width, height } = pixels([
            '..####..',
            '..####..',
            '.#....#.',
            '........',
            '........',
        ]);
        const base = measureBase(data, width, height, 1, 1);
        expect(base?.lift).toBe(2);
        expect(base?.halfWidth).toBe(3);
        expect(base?.centreX).toBe(0);
    });

    it('is as wide as the bottom slice of the drawing, off centre if the drawing is', () => {
        const { data, width, height } = pixels([
            '##########',
            '......####',
            '......#..#',
        ]);
        const base = measureBase(data, width, height, 1, 1);
        expect(base?.lift).toBe(0);
        // The bottom slice reaches the whole wide top, so the base is everything.
        expect(base?.halfWidth).toBe(5);
        expect(base?.centreX).toBe(0);
    });

    it('measures in texture units, not pixels', () => {
        const { data, width, height } = pixels([
            '....####',
            '....####',
            '........',
            '........',
        ]);
        const base = measureBase(data, width, height, 0.5, 0.5);
        expect(base?.lift).toBe(1);
        expect(base?.halfWidth).toBe(1);
        expect(base?.centreX).toBe(1);
    });

    it('has no base when nothing is drawn', () => {
        const { data, width, height } = pixels(['....', '....']);
        expect(measureBase(data, width, height, 1, 1)).toBeNull();
    });
});
