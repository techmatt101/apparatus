import { describe, expect, it } from 'vitest';
import { Side, type ScreenShape, screenEdgesFor } from './screenEdges';

/** An iPhone with a Dynamic Island on its side: 852 by 393, the island's 59 each side, the home bar's 21 at the bottom. */
const ISLAND_SIDEWAYS : ScreenShape = { width: 852, height: 393, insets: { top: 0, right: 59, bottom: 21, left: 59 }, cutoutSide: null, isIOS: true };
/** An iPhone with a notch on its side. */
const NOTCH_SIDEWAYS : ScreenShape = { width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 }, cutoutSide: null, isIOS: true };

describe('screenEdgesFor', () => {
    it("tucks into the corners beside the notch, but not alongside it", () => {
        const edges = screenEdgesFor(ISLAND_SIDEWAYS, 1);
        expect(edges.side(Side.LEFT, 12, 44)).toBeLessThan(10);
        expect(edges.side(Side.RIGHT, 12, 56)).toBeLessThan(10);
        expect(edges.side(Side.LEFT, 150, 200)).toBe(59);
        expect(edges.side(Side.LEFT, 360, 380)).toBeLessThan(10);
        // Not knowing which side it's on, both whole sides keep clear of it.
        expect(edges.safe).toEqual({ top: 0, right: 59, bottom: 21, left: 59 });
    });

    it('frees the whole side away from the notch', () => {
        const edges = screenEdgesFor({ ...ISLAND_SIDEWAYS, cutoutSide: Side.LEFT }, 1);
        expect(edges.safe.left).toBe(59);
        expect(edges.safe.right).toBeLessThan(10);
        expect(edges.side(Side.RIGHT, 150, 200)).toBeLessThan(10);
        expect(edges.side(Side.LEFT, 150, 200)).toBe(59);
    });

    it('keeps further from a notch than an island, which is shorter', () => {
        const island = screenEdgesFor(ISLAND_SIDEWAYS, 1), notch = screenEdgesFor(NOTCH_SIDEWAYS, 1);
        expect(island.side(Side.LEFT, 12, 110)).toBeLessThan(10);
        expect(notch.side(Side.LEFT, 12, 110)).toBe(47);
        expect(notch.side(Side.LEFT, 12, 70)).toBeLessThan(10);
    });

    it('works in UI pixels', () => {
        const edges = screenEdgesFor({ ...ISLAND_SIDEWAYS, cutoutSide: Side.LEFT }, 2);
        expect(edges.safe.left).toBe(29.5);
        expect(edges.safe.bottom).toBe(10.5);
        expect(edges.side(Side.LEFT, 75, 80)).toBe(29.5);
        expect(edges.side(Side.LEFT, 10, 30)).toBeLessThan(5);
    });

    it("leaves the browser's insets as they are anywhere else", () => {
        const upright = { width: 393, height: 852, insets: { top: 59, right: 0, bottom: 34, left: 0 }, cutoutSide: null, isIOS: true };
        expect(screenEdgesFor(upright, 1).side(Side.LEFT, 0, 10)).toBe(0);
        expect(screenEdgesFor(upright, 1).safe).toEqual(upright.insets);
        // An Android phone's punch hole could be anywhere, even a corner.
        const android = { ...ISLAND_SIDEWAYS, insets: { top: 0, right: 0, bottom: 0, left: 32 }, isIOS: false };
        expect(screenEdgesFor(android, 1).side(Side.LEFT, 12, 44)).toBe(32);
    });
});
