import { describe, expect, it } from 'vitest';
import { createRandom, Random } from '../../contract/math/random';
import { Countdown, Every } from './Countdown';
import { everyDrawnBy } from '../testing/roles';

/** A test frame and a real phone's two small ones. */
const FRAMES = [0.5, 1 / 6, 1 / 12];
const STEPS = 5000;

describe('Countdown', () => {
    it('is not running until started', () => {
        const countdown = new Countdown();
        expect(countdown.isRunning).toBe(false);
        expect(countdown.left).toBe(0);
        expect(countdown.fractionLeft).toBe(0);
        expect(countdown.tick(1)).toBe(false);
    });

    it('counts down from what it was started at, says so once as it runs out, and stays at 0', () => {
        const countdown = new Countdown();
        countdown.start(2);
        expect(countdown.isRunning).toBe(true);
        expect(countdown.total).toBe(2);
        expect(countdown.fractionLeft).toBe(1);
        expect(countdown.tick(0.5)).toBe(false);
        expect(countdown.left).toBe(1.5);
        expect(countdown.fractionLeft).toBe(0.75);
        expect(countdown.tick(3)).toBe(true);
        expect(countdown.left).toBe(0);
        expect(countdown.isRunning).toBe(false);
        expect(countdown.tick(0.5)).toBe(false);
        expect(countdown.left).toBe(0);
        expect(countdown.total).toBe(2);
    });

    it('starts again from wherever it was', () => {
        const countdown = new Countdown();
        countdown.start(5);
        countdown.tick(4);
        countdown.start(3);
        expect(countdown.left).toBe(3);
        expect(countdown.total).toBe(3);
        expect(countdown.tick(3)).toBe(true);
    });

    it('started from 0 is over already: it never runs out, and is no share of anything', () => {
        const countdown = new Countdown();
        countdown.start(0);
        expect(countdown.isRunning).toBe(false);
        expect(countdown.fractionLeft).toBe(0);
        expect(countdown.tick(0.5)).toBe(false);
    });

    for (const dt of FRAMES) {
        it(`keeps step with a cooldown written out by hand, every frame of ${STEPS} at ${dt}`, () => {
            const countdown = new Countdown();
            let cooldown = 0;
            let total = 0;
            const random = createRandom(7);
            for (let step = 0; step < STEPS; step++) {
                // Now and then started again: sometimes mid-run, more often once it's over.
                if (random.next() < (cooldown > 0 ? 0.01 : 0.2)) {
                    total = Math.round(random.next() * 80) / 7;
                    cooldown = total;
                    countdown.start(total);
                }
                let ranOut = false;
                if (cooldown > 0) {
                    cooldown = Math.max(cooldown - dt, 0);
                    ranOut = cooldown === 0;
                }
                expect(countdown.tick(dt)).toBe(ranOut);
                expect(Object.is(countdown.left, cooldown)).toBe(true);
                expect(countdown.isRunning).toBe(cooldown > 0);
                expect(Object.is(countdown.fractionLeft, total > 0 ? cooldown / total : 0)).toBe(true);
            }
        });
    }
});

describe('Every', () => {
    it('goes off once each time its wait runs down, and starts the wait again', () => {
        const every = new Every(2);
        expect(every.left).toBe(2);
        expect(every.tick(1)).toBe(false);
        expect(every.tick(1)).toBe(true);
        expect(every.left).toBe(2);
        expect(every.tick(1.5)).toBe(false);
        expect(every.tick(1.5)).toBe(true);
        expect(every.left).toBe(2);
    });

    it('waits `first` before it first goes off, when given', () => {
        const every = new Every(10, 1);
        expect(every.tick(1)).toBe(true);
        expect(every.left).toBe(10);
    });

    it('asks its wait for each next wait as it goes off, not for the first', () => {
        const waits = [3, 1, 4, 1, 5];
        let asked = 0;
        const next = () => waits[asked++];
        const every = everyDrawnBy(next, next());
        expect(asked).toBe(1);
        expect(every.left).toBe(3);
        every.tick(3);
        expect(asked).toBe(2);
        expect(every.left).toBe(1);
        const given = everyDrawnBy(() => waits[asked++], 6);
        expect(asked).toBe(2);
        expect(given.left).toBe(6);
    });

    for (const dt of FRAMES) {
        it(`keeps step with a fixed timer written out by hand, every frame of ${STEPS} at ${dt}`, () => {
            const EVERY = 3.7;
            const every = new Every(EVERY);
            let left = EVERY;
            for (let step = 0; step < STEPS; step++) {
                let wentOff = false;
                left -= dt;
                if (left <= 0) {
                    left = EVERY;
                    wentOff = true;
                }
                expect(every.tick(dt)).toBe(wentOff);
                expect(Object.is(every.left, left)).toBe(true);
            }
        });

        it(`keeps step with a random timer written out by hand, draw for draw, every frame of ${STEPS} at ${dt}`, () => {
            const theirs = createRandom(11), ours = createRandom(11);
            const between = (random : Random) => 2 + random.next() * 6;
            let left = 1.5;
            const every = everyDrawnBy(() => between(ours), 1.5);
            for (let step = 0; step < STEPS; step++) {
                let wentOff = false;
                left -= dt;
                if (left <= 0) {
                    left = between(theirs);
                    wentOff = true;
                }
                expect(every.tick(dt)).toBe(wentOff);
                expect(Object.is(every.left, left)).toBe(true);
            }
            expect(ours.next()).toBe(theirs.next());
        });
    }
});

describe('stopping and restarting', () => {
    it('a stopped countdown is over, and never says it ran out', () => {
        const countdown = new Countdown();
        countdown.start(5);
        countdown.tick(1);
        countdown.stop();
        expect(countdown.isRunning).toBe(false);
        expect(countdown.left).toBe(0);
        expect(countdown.fractionLeft).toBe(0);
        expect(countdown.tick(1)).toBe(false);
        countdown.start(2);
        expect(countdown.isRunning).toBe(true);
    });

    it('a restarted every waits what it was told, then carries on from its own time', () => {
        const every = new Every(4, 0);
        expect(every.tick(1)).toBe(true);
        every.restart(1.5);
        expect(every.left).toBe(1.5);
        expect(every.tick(1)).toBe(false);
        expect(every.tick(1)).toBe(true);
        expect(every.left).toBe(4);
    });

    it('restarting draws nothing from a random wait', () => {
        let draws = 0;
        const every = everyDrawnBy(() => { draws++; return 3; }, 1);
        every.restart(2);
        expect(draws).toBe(0);
        expect(every.tick(2)).toBe(true);
        expect(draws).toBe(1);
    });
});
