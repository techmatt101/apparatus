import { describe, expect, it } from 'vitest';
import { CurtainCounts } from '../debug/HitchMeter';
import { Curtain, CurtainHold, FALL_MS, GIVE_UP_MS, RISE_MS } from './Curtain';

function aCurtain() {
    const counts = new CurtainCounts();
    return { counts, curtain: new Curtain(counts) };
}

describe('the curtain', () => {
    it('starts down as a level starts and rises once the first view is ready, that wait not counted as a fall', () => {
        const { counts, curtain } = aCurtain();
        expect(curtain.opacity).toBe(1);
        expect(curtain.hold(true)).toBe(CurtainHold.STILL);
        curtain.update(100, false);
        curtain.update(150, true);
        expect(curtain.hold(true)).toBe(CurtainHold.PLAY);
        expect(curtain.opacity).toBeCloseTo(1 - 150 / RISE_MS);
        curtain.update(RISE_MS, true);
        expect(curtain.opacity).toBe(0);
        expect(counts).toMatchObject({ falls: 0, startMs: 250 });
    });

    it('falls the moment the view is not ready, holding the game, and rises once it is, counting the fall and the steps behind it', () => {
        const { counts, curtain } = aCurtain();
        curtain.update(16, true);
        curtain.update(RISE_MS, true);
        curtain.update(16, false);
        expect(curtain.isWaiting).toBe(true);
        expect(curtain.opacity).toBeCloseTo(16 / FALL_MS);
        // Chunks in view still loading: the game steps on unseen; all loaded and waiting for floors: it's held still.
        expect(curtain.hold(false)).toBe(CurtainHold.STEP_UNSEEN);
        curtain.steppedUnseen(16);
        curtain.steppedUnseen(16);
        expect(curtain.hold(true)).toBe(CurtainHold.STILL);
        curtain.update(FALL_MS, false);
        expect(curtain.opacity).toBe(1);
        curtain.update(64, true);
        expect(curtain.hold(true)).toBe(CurtainHold.PLAY);
        expect(counts).toMatchObject({ falls: 1, downMs: FALL_MS + 64, lastMs: FALL_MS + 64, lastSteps: 2, lastStepMs: 32, gaveUp: 0 });
        curtain.update(RISE_MS, true);
        expect(curtain.opacity).toBe(0);
    });

    it('gives up after waiting too long, says so once, and does not fall again until the view has been ready', () => {
        const { counts, curtain } = aCurtain();
        curtain.update(16, true);
        curtain.update(16, false);
        curtain.update(GIVE_UP_MS - 1, false);
        expect(curtain.gaveUp).toBe(false);
        curtain.update(1, false);
        expect(curtain.gaveUp).toBe(true);
        expect(curtain.hold(false)).toBe(CurtainHold.PLAY);
        curtain.update(RISE_MS, false);
        expect(curtain.gaveUp).toBe(false);
        expect(curtain.opacity).toBe(0);
        expect(curtain.isWaiting).toBe(false);
        expect(counts).toMatchObject({ gaveUp: 1, falls: 1 });
        curtain.update(16, true);
        curtain.update(16, false);
        expect(curtain.isWaiting).toBe(true);
    });

    it('does not count time the game is paused towards giving up', () => {
        const { counts, curtain } = aCurtain();
        curtain.update(16, true);
        curtain.update(16, false);
        curtain.update(GIVE_UP_MS * 2, false, true);
        expect(curtain.gaveUp).toBe(false);
        curtain.update(50, true);
        expect(counts).toMatchObject({ gaveUp: 0, falls: 1, lastMs: 50 });
    });

    it('once down, rises only on a frame drawn with nothing left out, but never falls for a picture left out in play', () => {
        const { curtain } = aCurtain();
        curtain.update(16, true, false, false);
        expect(curtain.isWaiting).toBe(true);
        curtain.update(16, true, false, true);
        expect(curtain.isWaiting).toBe(false);
        curtain.update(RISE_MS, true, false, false);
        expect(curtain.isWaiting).toBe(false);
        expect(curtain.opacity).toBe(0);
    });

    it('falls when told to, whatever the view, and rises once the view is ready and drawn whole', () => {
        const { counts, curtain } = aCurtain();
        curtain.update(16, true);
        curtain.fall();
        expect(curtain.isWaiting).toBe(true);
        curtain.update(FALL_MS, true, false, false);
        expect(curtain.opacity).toBe(1);
        curtain.update(16, true, false, true);
        expect(curtain.isWaiting).toBe(false);
        expect(counts).toMatchObject({ falls: 1, lastMs: FALL_MS + 16 });
    });
});
