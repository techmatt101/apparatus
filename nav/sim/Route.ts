import { IVector } from '../../contract/world/IVector';
import { Movable, Vector } from '../../sim/geometry/Vector';
import { TILE_SIZE } from '../../contract/world/constants';

const WAYPOINT_REACH = TILE_SIZE * 0.35;
/** How many waypoints `skipAhead` moves on past in one go, unless told otherwise. */
const SKIP_AHEAD_PER_STEP : number = 3;

/** Says whether nothing stands in the way of a straight walk from `from` to (x, y): a small named class beside the walker. */
export interface ClearWalks {
    isClearWalk(from : IVector, x : number, y : number) : boolean;
}

/** A planned walk, through tile centres (and maybe a point of its own at the end), followed one waypoint at a time. */
export class Route {
    readonly points : number[] = [];
    index : i32 = 0;

    private nextValue : Vector = new Vector(0, 0);
    private currentValue : Vector = new Vector(0, 0);

    get isEmpty() : boolean {
        return this.points.length === 0;
    }

    get isDone() : boolean {
        return this.index * 2 >= this.points.length;
    }

    /** The waypoint it's heading for, or null once the route is finished. */
    get current() : IVector | null {
        if (this.isDone) return null;
        this.currentValue.x = this.points[this.index * 2];
        this.currentValue.y = this.points[this.index * 2 + 1];
        return this.currentValue;
    }

    /** Follow a path of tiles, as returned by findPath or findEscape. */
    follow(tiles : readonly number[] | null) : void {
        this.clear();
        if (tiles === null) return;
        for (let i = 0; i < tiles.length; i += 2) {
            this.points.push((tiles[i] + 0.5) * TILE_SIZE);
            this.points.push((tiles[i + 1] + 0.5) * TILE_SIZE);
        }
    }

    /** Adds a waypoint to the end. */
    push(x : number, y : number) : void {
        this.points.push(x);
        this.points.push(y);
    }

    /** Takes the last waypoint off the end, if there is one. */
    dropLast() : void {
        if (this.points.length > 0) this.points.length -= 2;
    }

    clear() : void {
        this.points.length = 0;
        this.index = 0;
    }

    /** The waypoint to head for from here, or null once the route is finished. */
    next(pos : IVector, reach : number = WAYPOINT_REACH) : IVector | null {
        const points = this.points;
        while (this.index * 2 < points.length) {
            const x = points[this.index * 2], y = points[this.index * 2 + 1];
            if (Math.hypot(x - pos.x, y - pos.y) > reach) {
                this.nextValue.x = x;
                this.nextValue.y = y;
                return this.nextValue;
            }
            this.index++;
        }
        return null;
    }

    /** Moves on past waypoints it can already reach in a straight line, up to `max` per call. Never past the last one. */
    skipAhead(pos : IVector, walks : ClearWalks, max : number = SKIP_AHEAD_PER_STEP) : void {
        const points = this.points;
        const count = i32(points.length / 2);
        for (let skips = 0; skips < max && this.index + 1 < count; skips++) {
            const next = this.index + 1;
            if (!walks.isClearWalk(pos, points[next * 2], points[next * 2 + 1])) break;
            this.index = next;
        }
    }

    /**
     * Moves pos along the route by up to `budget`, landing on each waypoint it reaches, and on any
     * within `snap` of it even past the budget. Returns the distance moved.
     */
    walk(pos : Movable, budget : number, snap : number = 0) : number {
        const points = this.points;
        let left : number = budget, moved : number = 0;
        while (this.index * 2 < points.length && left > 0) {
            const x = points[this.index * 2], y = points[this.index * 2 + 1];
            const distance = Math.hypot(x - pos.x, y - pos.y);
            if (distance <= snap || distance <= left) {
                pos.set(x, y);
                left -= distance;
                moved += distance;
                this.index++;
                continue;
            }
            pos.set(pos.x + (x - pos.x) / distance * left, pos.y + (y - pos.y) / distance * left);
            moved += left;
            left = 0;
        }
        return moved;
    }
}

/** Moves pos straight towards (x, y) by up to `budget`, stopping `stopShort` from it. Returns the distance moved. */
export function stepTowards(pos : Movable, x : number, y : number, budget : number, stopShort : number = 0) : number {
    const distance = Math.hypot(x - pos.x, y - pos.y);
    const travel = Math.min(budget, distance - stopShort);
    if (travel <= 0 || distance === 0) return 0;
    pos.set(pos.x + (x - pos.x) / distance * travel, pos.y + (y - pos.y) / distance * travel);
    return travel;
}
