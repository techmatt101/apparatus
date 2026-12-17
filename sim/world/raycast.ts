import { TILE_SIZE } from '../../contract/world/constants';
import { SolidTiles } from './solidTiles';

export function castRay(solid : SolidTiles, originX : number, originY : number, directionX : number, directionY : number, maxDistance : number) : number {
    let tileX = Math.floor(originX / TILE_SIZE);
    let tileY = Math.floor(originY / TILE_SIZE);
    if (solid.isSolidTile(tileX, tileY)) {
        return 0;
    }

    const stepX = directionX > 0 ? 1 : -1;
    const stepY = directionY > 0 ? 1 : -1;
    const distancePerTileX = directionX === 0 ? Infinity : Math.abs(TILE_SIZE / directionX);
    const distancePerTileY = directionY === 0 ? Infinity : Math.abs(TILE_SIZE / directionY);
    const nextBoundaryX = directionX > 0 ? (tileX + 1) * TILE_SIZE : tileX * TILE_SIZE;
    const nextBoundaryY = directionY > 0 ? (tileY + 1) * TILE_SIZE : tileY * TILE_SIZE;
    let distanceToNextX = directionX === 0 ? Infinity : (nextBoundaryX - originX) / directionX;
    let distanceToNextY = directionY === 0 ? Infinity : (nextBoundaryY - originY) / directionY;

    while (true) {
        let distance : number;
        if (distanceToNextX < distanceToNextY) {
            distance = distanceToNextX;
            tileX += stepX;
            distanceToNextX += distancePerTileX;
        } else {
            distance = distanceToNextY;
            tileY += stepY;
            distanceToNextY += distancePerTileY;
        }
        if (distance >= maxDistance) {
            return maxDistance;
        }
        if (solid.isSolidTile(tileX, tileY)) {
            return distance;
        }
    }
}

export function hasClearLine(solid : SolidTiles, fromX : number, fromY : number, toX : number, toY : number) : boolean {
    const distance = Math.hypot(toX - fromX, toY - fromY);
    if (distance === 0) {
        return !solid.isSolidTile(Math.floor(fromX / TILE_SIZE), Math.floor(fromY / TILE_SIZE));
    }
    return castRay(solid, fromX, fromY, (toX - fromX) / distance, (toY - fromY) / distance, distance) >= distance;
}
