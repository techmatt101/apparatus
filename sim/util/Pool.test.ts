import { describe, expect, it } from 'vitest';
import { markReleased, Poolable } from './Pool';
import { poolOf } from '../testing/roles';

class Pooled extends Poolable {
    resets = 0;
    reset() {
        this.resets++;
    }
}

describe('Pool', () => {
    it('builds new objects while none are available', () => {
        let built = 0;
        const pool = poolOf(() => {
            built++;
            return new Pooled();
        });
        const first = pool.acquire();
        const second = pool.acquire();
        expect(first).not.toBe(second);
        expect(built).toBe(2);
        expect(pool.getSize()).toBe(2);
    });

    it('reuses released objects and resets them', () => {
        const pool = poolOf(() => new Pooled());
        const first = pool.acquire();
        pool.acquire();
        first.available = true;
        const reused = pool.acquire();
        expect(reused).toBe(first);
        expect(reused.available).toBe(false);
        expect(reused.resets).toBe(2);
        expect(pool.getSize()).toBe(2);
    });

    it('hands out prepopulated objects before building more', () => {
        let built = 0;
        const pool = poolOf(() => {
            built++;
            return new Pooled();
        }, 3);
        pool.acquire();
        pool.acquire();
        pool.acquire();
        expect(built).toBe(3);
    });

    it('hands out released objects before building more', () => {
        let built = 0;
        const pool = poolOf(() => {
            built++;
            return new Pooled();
        });
        const [first, second, third] = [pool.acquire(), pool.acquire(), pool.acquire()];
        first.available = true;
        second.available = true;
        third.available = true;
        pool.acquire();
        pool.acquire();
        pool.acquire();
        expect(built).toBe(3);
        expect(pool.getSize()).toBe(3);
    });

    it('by default hands back the latest built of those released, whatever order they came back in', () => {
        const pool = poolOf(() => new Pooled());
        const [first, second, third] = [pool.acquire(), pool.acquire(), pool.acquire()];
        markReleased(third);
        markReleased(first);
        markReleased(second);
        expect(pool.acquire()).toBe(third);
        expect(pool.acquire()).toBe(second);
        expect(pool.acquire()).toBe(first);
    });

    it('can hand back the last one released first, like a stack of spares', () => {
        let built = 0;
        const pool = poolOf(() => {
            built++;
            return new Pooled();
        }, 0, true);
        const [first, second, third] = [pool.acquire(), pool.acquire(), pool.acquire()];
        markReleased(third);
        markReleased(first);
        expect(pool.acquire()).toBe(first);
        markReleased(second);
        expect(pool.acquire()).toBe(second);
        expect(pool.acquire()).toBe(third);
        expect(built).toBe(3);
        const fourth = pool.acquire();
        expect(built).toBe(4);
        expect(fourth.resets).toBe(1);
        expect(third.resets).toBe(2);
        expect(third.available).toBe(false);
    });
});
