import { describe, expect, it } from 'vitest';
import { Haptics, REPEAT_GAP, TICK_GAP, type BuzzTable, type HapticDevice } from './haptics';

type Feel = 'soft' | 'hard';

const TABLE : BuzzTable<Feel> = {
    patterns: { soft: [10], hard: [50, 20, 50] },
    ticks: { soft: 1, hard: 2 },
    switchedOn: 'soft',
};

function device(can : { vibrate? : boolean; tick? : boolean }) {
    const done = { patterns: [] as Array<readonly number[]>, ticks: [] as number[] };
    let now = 0;
    let isOn = true;
    const it : HapticDevice = {
        vibrate: can.vibrate === true ? (pattern) => done.patterns.push(pattern) : undefined,
        tick: can.tick === true ? () => done.ticks.push(now) : undefined,
        later: (run, ms) => {
            const at = now;
            now += ms;
            run();
            now = at;
        },
        now: () => now,
        isOn: () => isOn,
        remember: (on) => isOn = on,
    };
    return { haptics: new Haptics(it, TABLE), done, wait: (ms : number) => now += ms };
}

describe('Haptics', () => {
    it("plays the game's own table: its patterns, its ticks, and its buzz for the switch coming on", () => {
        const vibrating = device({ vibrate: true });
        vibrating.haptics.buzz('hard');
        vibrating.haptics.toggle();
        vibrating.wait(REPEAT_GAP);
        vibrating.haptics.toggle();
        expect(vibrating.done.patterns).toEqual([[50, 20, 50], [10]]);

        const ticking = device({ tick: true });
        ticking.haptics.buzz('hard');
        expect(ticking.done.ticks).toEqual([0, TICK_GAP]);
    });
});
