import { describe, expect, it } from 'vitest';
import { Progress, HeadwayWatch, LoiterWatch, ProgressWatch } from './stuck';

const at = (x : number, y = 0) => ({ x, y });

describe('ProgressWatch', () => {
    const watch = () => {
        const subject = new ProgressWatch({ every: 10, atLeast: 6, strikes: 3 });
        subject.reset(at(0));
        return subject;
    };

    it('checks once a window, striking a window that falls short and calling it stuck on the last strike', () => {
        const subject = watch();
        const checks = [];
        for (let frame = 0; frame < 30; frame++) checks.push(subject.update(at(frame * 0.1), 1, true));
        expect(checks.filter((check) => check !== Progress.NONE)).toEqual([Progress.STRIKE, Progress.STRIKE, Progress.STUCK]);
        expect(checks[9]).toBe(Progress.STRIKE);
        expect(checks[29]).toBe(Progress.STUCK);
        expect(subject.strikes).toBe(0);
    });

    it('clears its strikes on a window that gets far enough', () => {
        const subject = watch();
        for (let frame = 0; frame < 10; frame++) subject.update(at(0), 1, true);
        expect(subject.strikes).toBe(1);
        let check = Progress.NONE;
        for (let frame = 0; frame < 10; frame++) check = subject.update(at(6), 1, true);
        expect(check).toBe(Progress.NONE);
        expect(subject.strikes).toBe(0);
    });

    it('starts the window again while not trying, but keeps the strikes', () => {
        const subject = watch();
        for (let frame = 0; frame < 10; frame++) subject.update(at(0), 1, true);
        for (let frame = 0; frame < 9; frame++) subject.update(at(0), 1, true);
        // Far off while resting: the window starts from there, so it isn't counted as progress.
        expect(subject.update(at(100), 1, false)).toBe(Progress.NONE);
        const checks = [];
        for (let frame = 0; frame < 20; frame++) checks.push(subject.update(at(100), 1, true));
        expect(checks[9]).toBe(Progress.STRIKE);
        expect(checks[19]).toBe(Progress.STUCK);
    });

    it('forgets everything on a reset', () => {
        const subject = watch();
        for (let frame = 0; frame < 25; frame++) subject.update(at(0), 1, true);
        subject.reset(at(0));
        expect(subject.strikes).toBe(0);
        const checks = [];
        for (let frame = 0; frame < 10; frame++) checks.push(subject.update(at(0), 1, true));
        expect(checks.indexOf(Progress.STRIKE)).toBe(9);
    });
});

describe('LoiterWatch', () => {
    const watch = () => {
        const subject = new LoiterWatch({ radius: 10, time: 5 });
        subject.reset(at(0));
        return subject;
    };

    it('says so once it has spent long enough trying to get away, and every frame after', () => {
        const subject = watch();
        const said = [];
        for (let frame = 0; frame < 7; frame++) said.push(subject.update(at(frame), 1, true));
        expect(said).toEqual([false, false, false, false, true, true, true]);
    });

    it("doesn't count time it isn't trying, nor let it off for it", () => {
        const subject = watch();
        for (let frame = 0; frame < 4; frame++) subject.update(at(2), 1, true);
        for (let frame = 0; frame < 50; frame++) expect(subject.update(at(2), 1, false)).toBe(false);
        expect(subject.time).toBe(4);
        expect(subject.update(at(2), 1, true)).toBe(true);
    });

    it('lets it off once it gets further than the radius, making there the new spot, trying or not', () => {
        const subject = watch();
        for (let frame = 0; frame < 4; frame++) subject.update(at(10), 1, true);
        expect(subject.update(at(10.5), 1, false)).toBe(false);
        expect(subject.time).toBe(0);
        for (let frame = 0; frame < 4; frame++) subject.update(at(1), 1, true);
        expect(subject.time).toBe(4);
    });
});

describe('HeadwayWatch', () => {
    const watch = () => new HeadwayWatch({ share: 0.25, time: 3 });

    it('calls it stuck after long enough making less than its share of the stride, then counts again', () => {
        const subject = watch();
        subject.reset(at(0));
        const said = [];
        for (let frame = 1; frame <= 6; frame++) said.push(subject.update(at(frame * 0.2), 1, true, 1));
        expect(said).toEqual([false, false, true, false, false, true]);
    });

    it('starts the count again on a good step, a frame not trying or no stride', () => {
        const subject = watch();
        subject.reset(at(0));
        subject.update(at(0), 1, true, 1);
        subject.update(at(0), 1, true, 1);
        expect(subject.update(at(0.25), 1, true, 1)).toBe(false);
        expect(subject.time).toBe(0);
        subject.update(at(0.25), 1, true, 1);
        subject.update(at(0.25), 1, false, 1);
        expect(subject.time).toBe(0);
        subject.update(at(0.25), 1, true, 1);
        subject.update(at(0.25), 1, true, 0);
        expect(subject.time).toBe(0);
    });

    it('measures each step from where it was last seen, even across a restart', () => {
        const subject = watch();
        subject.reset(at(0));
        subject.update(at(0), 1, true, 1);
        subject.restart();
        expect(subject.time).toBe(0);
        // A long way since it was last seen: a good step, though the count was restarted.
        subject.update(at(5), 1, true, 1);
        expect(subject.time).toBe(0);
        subject.reset(at(20));
        subject.update(at(20), 1, true, 1);
        expect(subject.time).toBe(1);
    });
});
