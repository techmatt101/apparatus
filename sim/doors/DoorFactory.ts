import { Door, DoorTile, NO_DOOR_TAG } from './Door';
import { Interactable } from '../core/components/Interactable';
import { Material } from '../core/components/Material';
import { Entity } from '../core/Entity';
import { ZIndexLayer } from '../core/level/ZIndexLayer';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { CHUNK_TILES, TILE_SIZE } from '../../contract/world/constants';
import { ChunkData, ChunkDoor } from '../../contract/world/chunk';
import { Listener } from '../util/Signal';
import { TileWriter } from '../world/solidTiles';

/**
 * What a game says about each of its doors, given the doorway as its chunk records it: how the door
 * looks, what it's marked as, and whether it hides in the wall. Handed to the DoorSpawner by whoever
 * builds it.
 */
export interface DoorStyle {
    /** Every picture of the door's swing (as sprite references), from shut to wide open. None leaves it undrawn. */
    frames(doorway : ChunkDoor) : number[];
    /** A number the game marks the door with (see Door.tag), or NO_DOOR_TAG for none. */
    tag(doorway : ChunkDoor) : number;
    /** Whether the door is part of the wall while it's shut, until it's revealed (see Door.isHidden). */
    isHidden(doorway : ChunkDoor) : boolean;
}

/** Doors with no pictures, no marks and nothing hidden. */
class PlainDoors implements DoorStyle {
    frames(doorway : ChunkDoor) : number[] {
        return [];
    }

    tag(doorway : ChunkDoor) : number {
        return NO_DOOR_TAG;
    }

    isHidden(doorway : ChunkDoor) : boolean {
        return false;
    }
}

/** Doors with no pictures, no marks and nothing hidden. */
export const PLAIN_DOORS : DoorStyle = new PlainDoors();

/** The `type` of every door's entity. */
export const DOOR_TYPE = 'Door';

/** Opens a door when someone uses it, or toggles it for a door that toggles when used (see Door.togglesWhenUsed). */
class OpensWhenUsed extends Listener<Entity> {
    private readonly door : Door;

    constructor(door : Door) {
        super();
        this.door = door;
    }

    hear(by : Entity) : void {
        if (this.door.togglesWhenUsed) {
            this.door.toggle(by);
        } else {
            this.door.open();
        }
    }
}

export function spawnDoor(tileMap : TileWriter) : Entity {
    const door = new Entity(DOOR_TYPE, new Point(0, 0, 0), new Box(TILE_SIZE, TILE_SIZE));

    const material = door.addComponent(new Material());
    material.zIndex = ZIndexLayer.BACKGROUND;
    const doorControl = door.addComponent(new Door(material, tileMap));
    const interactable = door.addComponent(new Interactable());

    interactable.used.on(new OpensWhenUsed(doorControl));

    door.build();

    return door;
}

/** Hangs a pooled door entity in a chunk's doorway, open or shut, styled as the game says. */
export function fitDoor(door : Entity, chunk : ChunkData, chunkDoor : ChunkDoor, isOpen : boolean, style : DoorStyle) : void {
    const tiles : DoorTile[] = [];
    for (let i = 0; i < chunkDoor.width; i++) {
        const x = chunkDoor.x + (chunkDoor.isHorizontal ? i : 0), y = chunkDoor.y + (chunkDoor.isHorizontal ? 0 : i);
        tiles.push({ x: chunk.cx * CHUNK_TILES + x, y: chunk.cy * CHUNK_TILES + y });
    }
    const first = tiles[0];
    const widthInPixels = (chunkDoor.isHorizontal ? chunkDoor.width : 1) * TILE_SIZE;
    const heightInPixels = (chunkDoor.isHorizontal ? 1 : chunkDoor.width) * TILE_SIZE;
    door.geometry.width = widthInPixels;
    door.geometry.height = heightInPixels;
    door.pos.set(first.x * TILE_SIZE + widthInPixels / 2, first.y * TILE_SIZE + heightInPixels / 2);
    door.components.door!.fit(tiles, style.frames(chunkDoor), isOpen, style.tag(chunkDoor), style.isHidden(chunkDoor));
}
