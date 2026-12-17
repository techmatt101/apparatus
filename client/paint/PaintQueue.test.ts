import { describe, expect, it } from 'vitest';
import { type PaintJob, PaintQueue } from './PaintQueue';

/** A job of `slices` slices, noting each one done in `done`. */
function job(id : number, priority : number, done : string[], slices = 1) : PaintJob {
    let left = slices;
    return {
        id, priority, step: () => {
            done.push(`${id}`);
            return --left === 0;
        },
    };
}

/** Does slices until the queue is empty, as the worker does: one slice of the most urgent job a turn. */
function runAll(queue : PaintQueue) {
    for (let job = queue.next(); job !== null; job = queue.next()) if (job.step()) queue.finish(job);
}

describe("the paint worker's queue", () => {
    it('hands out the lowest priority number first, and of one priority the oldest', () => {
        const queue = new PaintQueue(), done : string[] = [];
        queue.add(job(1, 5, done));
        queue.add(job(2, 1, done));
        queue.add(job(3, 5, done));
        queue.add(job(4, 1, done));
        runAll(queue);
        expect(done).toEqual(['2', '4', '1', '3']);
    });

    it('cancels a job not yet begun, and refuses to cancel one unknown', () => {
        const queue = new PaintQueue(), done : string[] = [];
        queue.add(job(1, 0, done, 2));
        queue.add(job(2, 0, done));
        const first = queue.next()!;
        first.step();
        expect(queue.cancel(2)).toBe(true);
        expect(queue.cancel(99)).toBe(false);
        runAll(queue);
        expect(done).toEqual(['1', '1']);
        expect(queue.size).toBe(0);
    });

    it('drops a job under way at its next slice, telling it to stop', () => {
        const queue = new PaintQueue(), done : string[] = [];
        let stopped = 0;
        queue.add({ ...job(1, 0, done, 3), stop: () => stopped++ });
        queue.add(job(2, 1, done));
        queue.next()!.step();
        expect(queue.cancel(1)).toBe(true);
        expect(stopped).toBe(1);
        runAll(queue);
        expect(done).toEqual(['1', '2']);
        expect(queue.size).toBe(0);
    });

    it('does one slice at a time, and lets a more urgent job asked for between slices go first', () => {
        const queue = new PaintQueue(), done : string[] = [];
        queue.add(job(1, 5, done, 3));
        const long = queue.next()!;
        long.step();
        queue.add(job(2, 1, done));
        runAll(queue);
        expect(done).toEqual(['1', '2', '1', '1']);
    });

    it('keeps a begun job until it is finished', () => {
        const queue = new PaintQueue(), done : string[] = [];
        queue.add(job(1, 0, done, 2));
        expect(queue.next()!.step()).toBe(false);
        expect(queue.size).toBe(1);
        const again = queue.next()!;
        expect(again.id).toBe(1);
        expect(again.step()).toBe(true);
        queue.finish(again);
        expect(queue.size).toBe(0);
        expect(queue.next()).toBeNull();
    });
});
