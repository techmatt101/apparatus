import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loggingDocument } from '../testing/canvasLog';
import { listedBy } from '../testing/drawLog';
import { ArtSprite } from './ArtSprite';

/** A box 10 by 6 whose art's origin is 2 in from its left and 4 down from its top: its middle is at (3, -1) from the origin. */
const ART = new ArtSprite('art-sprite-test', -2, -4, 10, 6, (ctx) => ctx.fillRect(-2, -4, 10, 6));

/** The box's numbers in a sprite line (x, y, width, height), and its options. */
const placed = (line : string) => line.split(' ').slice(2).join(' ');

describe('a piece of art drawn by its origin', () => {
    beforeEach(() => {
        vi.stubGlobal('document', loggingDocument);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('puts its box where the art round that origin goes', () => {
        expect(listedBy((list) => ART.draw(list, 10, 20)).map(placed)).toEqual(['8,16,10,6']);
    });

    it('turns it about its origin, as a canvas turned before painting it', () => {
        // The middle, (3, -1) from the origin, turned a quarter clockwise is (1, 3) from it: the box's middle at (11, 23).
        expect(listedBy((list) => ART.draw(list, 10, 20, Math.PI / 2)).map(placed)).toEqual(['6,20,10,6 turn=1.5708']);
    });

    it('scales and mirrors it about its origin', () => {
        // Mirrored, the middle is at (-3, -1): the box's middle at (7, 19). Doubled, at (16, 18).
        expect(listedBy((list) => ART.draw(list, 10, 20, 0, -1, 1)).map(placed)).toEqual(['2,16,10,6 scale=-1,1']);
        expect(listedBy((list) => ART.draw(list, 10, 20, 0, 2)).map(placed)).toEqual(['11,15,10,6 scale=2,2']);
    });

    it('is painted once and kept', () => {
        expect(ART.texture()).toBe(ART.texture());
        expect(ART.texture().width).toBe(10);
    });
});
