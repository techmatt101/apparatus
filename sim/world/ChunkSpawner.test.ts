import { describe, expect, it } from 'vitest';
import { ChunkSpawner, spawnKey, SPAWNS_PER_CHUNK } from './ChunkSpawner';
import { StaticChunkSource } from './StaticChunkSource';
import { Entity } from '../core/Entity';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { PoolFactory } from '../util/Pool';
import { type ChunkData } from '../../contract/world/chunk';
import { asciiChunks } from '../../mapgen/sim/asciiChunks';

/** What's remembered of a lamp: where it was left, and whether it was broken. */
class LeftLamp {
    x : number;
    isBroken : boolean;

    constructor(x : number, isBroken : boolean) {
        this.x = x;
        this.isBroken = isBroken;
    }
}

class Lamps extends PoolFactory<Entity> {
    made : Entity[] = [];

    create() {
        const lamp = new Entity('Lamp', new Point(0, 0, 0), new Box(10, 10));
        this.made.push(lamp);
        return lamp;
    }
}

/** Two lamps a chunk, at x = 10 and 20 into it; a broken lamp is remembered where it was left, a whole one forgotten; the second spawn of chunk 2 is always empty. */
class LampSpawner extends ChunkSpawner<ChunkData, LeftLamp> {
    broken = new Set<Entity>();

    spawnCount() {
        return 2;
    }

    fit(lamp : Entity, chunk : ChunkData, index : number, left : LeftLamp | null) {
        lamp.pos.set(left !== null ? left.x : chunk.cx * 1000 + (index + 1) * 10, 0);
        if (left !== null && left.isBroken) this.broken.add(lamp);
        else this.broken.delete(lamp);
    }

    remember(lamp : Entity) {
        return this.broken.has(lamp) ? new LeftLamp(lamp.pos.x, true) : null;
    }

    skips(chunk : ChunkData, index : number) {
        return chunk.cx === 2 && index === 1;
    }
}

function chunkAt(cx : number) {
    const [chunk] = asciiChunks(['#.#']);
    return { ...chunk, cx };
}

function lit(lamps : Lamps) {
    return lamps.made.filter((lamp) => lamp.active).map((lamp) => lamp.pos.x).sort((a, b) => a - b);
}

describe('ChunkSpawner', () => {
    it('sets out a thing at each spawn of the chunks loaded already and as they load, and takes them up as they unload', () => {
        const chunks = new StaticChunkSource(), lamps = new Lamps();
        chunks.load(chunkAt(0));
        const spawner = new LampSpawner(lamps);
        expect(lamps.made).toHaveLength(0);
        spawner.listen(chunks);
        chunks.load(chunkAt(1));
        expect(lit(lamps)).toEqual([10, 20, 1010, 1020]);
        chunks.unload(0, 0);
        expect(lit(lamps)).toEqual([1010, 1020]);
        chunks.load(chunkAt(2));
        expect(lit(lamps)).toEqual([1010, 1020, 2010]);
        expect(lamps.made).toHaveLength(4);
    });

    it('remembers what the game says of each spawn as its chunk unloads, and sets it out so when the chunk comes back', () => {
        const chunks = new StaticChunkSource(), lamps = new Lamps(), spawner = new LampSpawner(lamps);
        spawner.listen(chunks);
        chunks.load(chunkAt(1));
        const lamp = lamps.made[1];
        lamp.pos.x = 1055;
        spawner.broken.add(lamp);
        chunks.unload(1, 0);
        expect(spawner.rememberedAt(1, 0, 1)).toEqual(new LeftLamp(1055, true));
        expect(spawner.rememberedAt(1, 0, 0)).toBeNull();
        chunks.load(chunkAt(1));
        expect(lit(lamps)).toEqual([1010, 1055]);
        spawner.broken.clear();
        chunks.unload(1, 0);
        expect(spawner.rememberedAt(1, 0, 1)).toBeNull();
    });

    it('keys each spawn by a whole number of its own, exact either side of the origin', () => {
        const keys = new Set<number>();
        for (let cx = -2; cx <= 2; cx++) for (let cy = -2; cy <= 2; cy++) for (const index of [0, 1, SPAWNS_PER_CHUNK - 1]) keys.add(spawnKey(cx, cy, index));
        expect(keys.size).toBe(75);
        for (const key of keys) expect(Number.isInteger(key)).toBe(true);
    });
});
