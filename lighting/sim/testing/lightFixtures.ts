import { Polygon } from '../Polygon';
import { TILE_SIZE } from '../../../contract/world/constants';

/** A polygon of these numbers, x then y for each point. */
export function polygonOf(values : number[]) : Polygon {
    const polygon = new Polygon();
    for (let i = 0; i + 1 < values.length; i += 2) polygon.add(values[i], values[i + 1]);
    return polygon;
}

/** A polygon's numbers, as a plain list. */
export function floatsOf(polygon : Polygon) : number[] {
    return Array.from(polygon.points.subarray(0, polygon.floats));
}

/** Whether (x, y) is inside a polygon, by the even-odd rule. */
export function isInsidePolygon(polygon : Polygon, x : number, y : number) : boolean {
    const points = polygon.points, floats = polygon.floats;
    let inside = false;
    for (let i = 0, j = floats - 2; i < floats; j = i, i += 2) {
        const yi = points[i + 1], yj = points[j + 1], xi = points[i], xj = points[j];
        const crosses = (yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi;
        if (crosses) inside = !inside;
    }
    return inside;
}

/** The angle of each point of a polygon from `fromFloat` on, seen from (originX, originY). */
export function anglesOf(polygon : Polygon, fromFloat : number, originX : number, originY : number) : number[] {
    const angles : number[] = [];
    const points = polygon.points;
    for (let i = fromFloat; i < polygon.floats; i += 2) angles.push(Math.atan2(points[i + 1] - originY, points[i] - originX));
    return angles;
}

/** A square of floor, `size` tiles a side. */
export function openRows(size : number) : string[] {
    return Array.from({ length: size }, () => '.'.repeat(size));
}

/** A square room, `size` tiles a side counting its walls. */
export function openRoom(size : number) : string[] {
    const rows = ['#'.repeat(size)];
    for (let i = 1; i < size - 1; i++) rows.push(`#${'.'.repeat(size - 2)}#`);
    rows.push('#'.repeat(size));
    return rows;
}

/** A side of `roomsWithPillars`, in tiles: three chunks. */
export const ROOMS_SIZE = 48;
const ROOM_PITCH = 12;
const PILLAR_PITCH = 4;
const PILLAR_AT = 2;
const DOORWAY = [5, 6];

/**
 * A world of rooms over three chunks a side, standing in for a generated one: a wall round it and every 12 tiles across
 * and down, each with a doorway two tiles wide in the middle of every room's side, and a pillar every 4 tiles between.
 * Plenty of corners, near and far.
 */
export function roomsWithPillars() : string[] {
    const rows : string[] = [];
    for (let y = 0; y < ROOMS_SIZE; y++) {
        let row = '';
        for (let x = 0; x < ROOMS_SIZE; x++) row += isWallAt(x, y) ? '#' : '.';
        rows.push(row);
    }
    return rows;
}

function isWallAt(x : number, y : number) : boolean {
    if (x === 0 || y === 0 || x === ROOMS_SIZE - 1 || y === ROOMS_SIZE - 1) return true;
    if (x % ROOM_PITCH === 0) return !DOORWAY.includes(y % ROOM_PITCH);
    if (y % ROOM_PITCH === 0) return !DOORWAY.includes(x % ROOM_PITCH);
    return x % PILLAR_PITCH === PILLAR_AT && y % PILLAR_PITCH === PILLAR_AT;
}

/** An open spot in `roomsWithPillars`, in the world: the middle of the first room's tile (4, 4). */
export const OPEN_SPOT = { x: 4.5 * TILE_SIZE, y: 4.5 * TILE_SIZE };
