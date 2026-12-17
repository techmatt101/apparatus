import { describe, expect, it } from 'vitest';
import { CopiesInFlight } from './CopiesInFlight';

/** A queue whose work is done when the test says: each `whenDone` waits for the next `finish`. */
function queue() {
    let finishes : (() => void)[] = [];
    const whenDone = () => new Promise<void>((resolve) => {
        finishes.push(resolve);
    });
    const finish = async () => {
        const now = finishes;
        finishes = [];
        for (const resolve of now) resolve();
        // Let the promises' handlers run.
        await Promise.resolve();
        await Promise.resolve();
    };
    return { whenDone, finish };
}

describe('canvases copied to the GPU and given back', () => {
    it('gives a canvas back only once the queue is done with its copy, and only once', async () => {
        const { whenDone, finish } = queue();
        const copies = new CopiesInFlight(whenDone);
        const freed : string[] = [];
        copies.add(() => freed.push('a'));
        copies.add(() => freed.push('b'));
        expect(copies.count).toBe(2);
        await Promise.resolve();
        expect(freed).toEqual([]);
        await finish();
        expect(freed).toEqual(['a', 'b']);
        expect(copies.count).toBe(0);
        await finish();
        expect(freed).toEqual(['a', 'b']);
    });

    it('gives every canvas back at once when the device is lost or destroyed, and none twice when its queue settles after', async () => {
        const { whenDone, finish } = queue();
        const copies = new CopiesInFlight(whenDone);
        const freed : string[] = [];
        copies.add(() => freed.push('a'));
        copies.add(() => freed.push('b'));
        copies.flush();
        expect(freed).toEqual(['a', 'b']);
        expect(copies.count).toBe(0);
        // The spec settles a lost device's promises too: nothing is given back again.
        await finish();
        expect(freed).toEqual(['a', 'b']);
    });

    it('gives a canvas back if the queue\'s promise is rejected, so nothing waits for good', async () => {
        const copies = new CopiesInFlight(() => Promise.reject(new Error('lost')));
        const freed : string[] = [];
        copies.add(() => freed.push('a'));
        await Promise.resolve();
        await Promise.resolve();
        expect(freed).toEqual(['a']);
        expect(copies.count).toBe(0);
    });
});
