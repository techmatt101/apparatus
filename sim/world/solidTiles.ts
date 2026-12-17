import { TILE_SIZE } from '../../contract/world/constants';
import { IVector } from '../../contract/world/IVector';
import { TileType } from '../../contract/world/TileType';

/** Which tiles nothing can pass through. */
export interface SolidTiles {
    isSolidTile(tileX : number, tileY : number) : boolean;
}

/** Tiles that can be changed in place (a door opening, a wall falling). */
export interface TileWriter {
    setTile(tileX : number, tileY : number, type : TileType) : void;
}

/** Whether a square reaching `radius` either side of (x, y) has a corner in a solid tile. */
export function touchesSolid(tiles : SolidTiles, x : number, y : number, radius : number) : boolean {
    const r = radius;
    return tiles.isSolidTile(Math.floor((x - r) / TILE_SIZE), Math.floor((y - r) / TILE_SIZE))
        || tiles.isSolidTile(Math.floor((x + r) / TILE_SIZE), Math.floor((y - r) / TILE_SIZE))
        || tiles.isSolidTile(Math.floor((x - r) / TILE_SIZE), Math.floor((y + r) / TILE_SIZE))
        || tiles.isSolidTile(Math.floor((x + r) / TILE_SIZE), Math.floor((y + r) / TILE_SIZE));
}

/** How fast something moves, in each axis. */
export interface Velocity {
    vx : number;
    vy : number;
}

/** Hears a body bounce off a wall as it slides (see slideAgainstWalls). */
export abstract class WallBounce<B> {
    abstract bounced(body : B) : void;
}

/**
 * Moves a body by its velocity over `dt`, one axis at a time so it slides round corners: across, then
 * down. Where that axis would take it into a solid tile it stays put on that axis, its speed along it
 * turns round keeping `bounce` of it, and `onBounce` hears of it there and then.
 */
export function slideAgainstWalls<B extends IVector>(
    body : B, velocity : Velocity, dt : number, radius : number, tiles : SolidTiles, bounce : number, onBounce : WallBounce<B>,
) : void {
    const nextX = body.x + velocity.vx * dt;
    if (touchesSolid(tiles, nextX, body.y, radius)) {
        velocity.vx = -velocity.vx * bounce;
        onBounce.bounced(body);
    } else {
        body.x = nextX;
    }
    const nextY = body.y + velocity.vy * dt;
    if (touchesSolid(tiles, body.x, nextY, radius)) {
        velocity.vy = -velocity.vy * bounce;
        onBounce.bounced(body);
    } else {
        body.y = nextY;
    }
}
