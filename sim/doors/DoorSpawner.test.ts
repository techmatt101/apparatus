import { describe, expect, it } from 'vitest';
import { Listener } from '../util/Signal';
import { DoorSpawner } from './DoorSpawner';
import type { Entity } from '../core/Entity';
import { levelOn } from '../testing/levelFixtures';
import { FakeChunkSource } from '../../mapgen/sim/testing/chunkFixtures';
import { asciiChunks } from '../../mapgen/sim/asciiChunks';
import { TileType } from '../../contract/world/TileType';
import { DOOR_TYPE } from './DoorFactory';
/** A room with a door two tiles wide at (5, 0) of its top wall, as chunk (cx, 0). */
function chunkWithDoor(cx : number) {
    const [chunk] = asciiChunks([
        '#####DD#####',
        '#..........#',
        '############',
    ]);
    return { ...chunk, cx };
}

function activeDoors(entities : Entity[]) {
    return entities.filter((entity) => entity.type === DOOR_TYPE && entity.active);
}

describe('DoorSpawner', () => {
    it('places a door entity for every doorway in loaded chunks and removes them on unload', () => {
        const chunks = new FakeChunkSource();
        const { level } = levelOn(chunks);
        new DoorSpawner(level);
        chunks.load(chunkWithDoor(0));
        chunks.load(chunkWithDoor(1));
        expect(activeDoors(level.getEntities()).length).toBe(2);
        chunks.unload(0, 0);
        expect(activeDoors(level.getEntities()).length).toBe(1);
    });

    it('reuses door entities from its pool', () => {
        const chunks = new FakeChunkSource();
        const { level } = levelOn(chunks);
        new DoorSpawner(level);
        chunks.load(chunkWithDoor(0));
        chunks.unload(0, 0);
        chunks.load(chunkWithDoor(5));
        expect(level.getEntities().filter((entity) => entity.type === DOOR_TYPE).length).toBe(1);
    });

    it('remembers which doors were left open when a chunk is reloaded', () => {
        const chunks = new FakeChunkSource();
        const { level, tileMap } = levelOn(chunks);
        new DoorSpawner(level);
        chunks.load(chunkWithDoor(0));
        activeDoors(level.getEntities())[0].components.door!.open();
        expect(tileMap.tileAt(5, 0)).toBe(TileType.FLOOR);

        chunks.unload(0, 0);
        chunks.load(chunkWithDoor(0));
        expect(activeDoors(level.getEntities())[0].components.door!.isOpen).toBe(true);
        expect(tileMap.tileAt(5, 0)).toBe(TileType.FLOOR);
    });

    it('remembers a door shut again as shut when its chunk is reloaded', () => {
        const chunks = new FakeChunkSource();
        const { level, tileMap } = levelOn(chunks);
        new DoorSpawner(level);
        chunks.load(chunkWithDoor(0));
        const door = activeDoors(level.getEntities())[0].components.door!;
        door.open();
        door.close();
        expect(tileMap.tileAt(5, 0)).toBe(TileType.DOOR);

        chunks.unload(0, 0);
        chunks.load(chunkWithDoor(0));
        expect(activeDoors(level.getEntities())[0].components.door!.isOpen).toBe(false);
        expect(tileMap.tileAt(5, 0)).toBe(TileType.DOOR);
    });

    it('tells whoever hung the doors each time one swings open or shut', () => {
        const chunks = new FakeChunkSource();
        const { level } = levelOn(chunks);
        const swung : Entity[] = [];
        new DoorSpawner(level).swung.onClosure((door) => swung.push(door));
        chunks.load(chunkWithDoor(0));
        const entity = activeDoors(level.getEntities())[0];
        entity.components.door!.open();
        entity.components.door!.close();
        expect(swung).toEqual([entity, entity]);
    });

    it('finds the doors near a point', () => {
        const chunks = new FakeChunkSource();
        const { level } = levelOn(chunks);
        const spawner = new DoorSpawner(level);
        chunks.load(chunkWithDoor(0));
        chunks.load(chunkWithDoor(1));
        const near : Entity[] = [];
        const door = activeDoors(level.getEntities())[0];
        spawner.forEachDoorNear(door.pos, 10, new Gathers(near));
        expect(near).toEqual([door]);
    });
});

/** Gathers each door it hears of. */
class Gathers extends Listener<Entity> {
    constructor(private readonly found : Entity[]) {
        super();
    }

    hear(door : Entity) : void {
        this.found.push(door);
    }
}
