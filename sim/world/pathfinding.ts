/** Says which tiles a walker may step on: a small named class beside the walker. */
export interface WalkableTiles {
    isWalkable(tileX : number, tileY : number) : boolean;
}

/** An extra cost (never negative) for stepping on to a tile, on top of the step itself, to steer paths away from tiles without ruling them out. */
export interface TileCosts {
    costAt(tileX : number, tileY : number) : number;
}

/** Which room a tile is in, as any id, or -1 outside rooms (the TileMap is one). */
export interface RoomIds {
    roomIdAt(tileX : number, tileY : number) : number;
}

const KEY_OFFSET : number = 32768;
const KEY_ROWS : number = 65536;
const DIAGONAL_COST = Math.SQRT2;
const DEFAULT_SEARCH_LIMIT : number = 4000;

export const tileKey = (tileX : number, tileY : number) : number => (tileX + KEY_OFFSET) * KEY_ROWS + (tileY + KEY_OFFSET);
const keyX = (key : number) : number => Math.floor(key / KEY_ROWS) - KEY_OFFSET;
const keyY = (key : number) : number => (key - Math.floor(key / KEY_ROWS) * KEY_ROWS) - KEY_OFFSET;

const NEIGHBOUR_X = [1, -1, 0, 0, 1, 1, -1, -1];
const NEIGHBOUR_Y = [0, 0, 1, -1, 1, -1, 1, -1];

/** Octile distance: the exact cost of an unobstructed walk with 8-way moves. */
function octile(fromX : number, fromY : number, toX : number, toY : number) : number {
    const dx = Math.abs(toX - fromX), dy = Math.abs(toY - fromY);
    return Math.max(dx, dy) + (DIAGONAL_COST - 1) * Math.min(dx, dy);
}

class MinHeap {
    private keys : number[] = [];
    private scores : number[] = [];

    get size() : number {
        return this.keys.length;
    }

    push(key : number, score : number) : void {
        const keys = this.keys, scores = this.scores;
        let index = keys.length;
        keys.push(key);
        scores.push(score);
        while (index > 0) {
            const parent = (index - 1) >> 1;
            if (scores[parent] <= score) break;
            keys[index] = keys[parent];
            scores[index] = scores[parent];
            index = parent;
        }
        keys[index] = key;
        scores[index] = score;
    }

    pop() : number {
        const keys = this.keys, scores = this.scores;
        const top = keys[0];
        const lastKey = keys.pop()!, lastScore = scores.pop()!;
        const length = keys.length;
        if (length === 0) return top;
        let index : i32 = 0;
        while (true) {
            const left = index * 2 + 1;
            if (left >= length) break;
            const right = left + 1;
            const child = right < length && scores[right] < scores[left] ? right : left;
            if (scores[child] >= lastScore) break;
            keys[index] = keys[child];
            scores[index] = scores[child];
            index = child;
        }
        keys[index] = lastKey;
        scores[index] = lastScore;
        return top;
    }
}

/** How `findPath` searches, set fluently: `new PathOptions().upTo(PATH_LIMIT).orClosest()`. */
export class PathOptions {
    /** Stop searching after this many tiles have been expanded. */
    limit : number = DEFAULT_SEARCH_LIMIT;
    /** When the goal can't be reached, return the path to the closest tile that can. */
    allowPartial : boolean = false;
    /** An extra cost for stepping on to a tile, or null for none. */
    cost : TileCosts | null = null;

    /** Stops searching after this many tiles have been expanded. */
    upTo(limit : number) : PathOptions {
        this.limit = limit;
        return this;
    }

    /** When the goal can't be reached, gives the path to the closest tile that can be. */
    orClosest(allowPartial : boolean = true) : PathOptions {
        this.allowPartial = allowPartial;
        return this;
    }

    /** Steers the path away from tiles with an extra cost for stepping on to them. */
    costing(cost : TileCosts) : PathOptions {
        this.cost = cost;
        return this;
    }
}

/** Whether a walker heading for (toX, toY) may step on to a tile: the goal itself always. */
function canEnter(walkable : WalkableTiles, x : number, y : number, toX : number, toY : number) : boolean {
    return (x === toX && y === toY) || walkable.isWalkable(x, y);
}

/**
 * A* over the tile grid with 8-way moves. Diagonal steps are only taken when both
 * neighbouring straight tiles are walkable, so paths never clip a wall corner.
 * Returns the tiles to walk through as a flat [x0, y0, x1, y1, ...] list, ending on
 * the goal and not including the start, or null when there is no way there.
 */
export function findPath(walkable : WalkableTiles, fromX : number, fromY : number, toX : number, toY : number, options : PathOptions = new PathOptions()) : number[] | null {
    if (fromX === toX && fromY === toY) return [];
    const limit = options.limit;
    const startKey = tileKey(fromX, fromY), goalKey = tileKey(toX, toY);
    const extraCost = options.cost;

    const open = new MinHeap();
    const costSoFar = new Map<number, number>();
    const cameFrom = new Map<number, number>();
    const closed = new Set<number>();
    costSoFar.set(startKey, 0);
    open.push(startKey, octile(fromX, fromY, toX, toY));

    let closestKey = startKey;
    let closestDistance = octile(fromX, fromY, toX, toY);
    let expanded : number = 0;

    while (open.size > 0 && expanded < limit) {
        const key = open.pop();
        if (key === goalKey) return walkBack(cameFrom, goalKey, startKey);
        if (closed.has(key)) continue;
        closed.add(key);
        expanded++;
        const x = keyX(key), y = keyY(key);
        const cost = costSoFar.get(key)!;
        const remaining = octile(x, y, toX, toY);
        if (remaining < closestDistance) {
            closestDistance = remaining;
            closestKey = key;
        }
        for (let n = 0; n < 8; n++) {
            const dx = NEIGHBOUR_X[n], dy = NEIGHBOUR_Y[n];
            const nx = x + dx, ny = y + dy;
            if (!canEnter(walkable, nx, ny, toX, toY)) continue;
            const isDiagonal = dx !== 0 && dy !== 0;
            if (isDiagonal && (!canEnter(walkable, x + dx, y, toX, toY) || !canEnter(walkable, x, y + dy, toX, toY))) continue;
            const neighbour = tileKey(nx, ny);
            if (closed.has(neighbour)) continue;
            const nextCost = cost + (isDiagonal ? DIAGONAL_COST : 1) + (extraCost === null ? 0 : extraCost.costAt(nx, ny));
            if (costSoFar.has(neighbour) && costSoFar.get(neighbour)! <= nextCost) continue;
            costSoFar.set(neighbour, nextCost);
            cameFrom.set(neighbour, key);
            open.push(neighbour, nextCost + octile(nx, ny, toX, toY));
        }
    }

    if (options.allowPartial !== true || closestKey === startKey) return null;
    return walkBack(cameFrom, closestKey, startKey);
}

function walkBack(cameFrom : Map<number, number>, endKey : number, startKey : number) : number[] {
    const reversed : number[] = [];
    let key = endKey;
    while (key !== startKey) {
        reversed.push(keyY(key));
        reversed.push(keyX(key));
        key = cameFrom.get(key)!;
    }
    return reversed.reverse();
}

/** How `findEscape` looks for somewhere safe, set fluently: `new EscapeOptions(range).keepingClear(radius)`. */
export class EscapeOptions {
    /** How far to look for somewhere safe, measured in tiles walked. */
    readonly range : number;
    /** Never walk through tiles this close (in tiles) to the threat, so a runaway doesn't dash past it. */
    dangerRadius : number = 0;
    /** Which room each tile is in, or null for none known. Lets runaways prefer leaving the room. */
    rooms : RoomIds | null = null;
    /** How much a spot in another room (not the start's or the threat's) is worth, in tiles of distance. */
    leaveRoomBonus : number = 0;

    constructor(range : number) {
        this.range = range;
    }

    /** Never walks through tiles this close (in tiles) to the threat. */
    keepingClear(dangerRadius : number) : EscapeOptions {
        this.dangerRadius = dangerRadius;
        return this;
    }

    /** Prefers a spot in another room than the start's or the threat's, by `bonus` tiles of distance. */
    preferringOtherRooms(rooms : RoomIds | null, bonus : number) : EscapeOptions {
        this.rooms = rooms;
        this.leaveRoomBonus = bonus;
        return this;
    }
}

/** How a getaway scores a spot: further from the threat is better, and another room better still. */
class Safety {
    private readonly threatX : number;
    private readonly threatY : number;
    private readonly rooms : RoomIds | null;
    private readonly leaveRoomBonus : number;
    private readonly startRoom : number;
    private readonly threatRoom : number;

    constructor(fromX : number, fromY : number, threatX : number, threatY : number, rooms : RoomIds | null, leaveRoomBonus : number) {
        this.threatX = threatX;
        this.threatY = threatY;
        this.rooms = rooms;
        this.leaveRoomBonus = leaveRoomBonus;
        this.startRoom = rooms === null ? -1 : rooms.roomIdAt(fromX, fromY);
        this.threatRoom = rooms === null ? -1 : rooms.roomIdAt(Math.round(threatX), Math.round(threatY));
    }

    of(x : number, y : number) : number {
        let score = Math.hypot(x - this.threatX, y - this.threatY);
        const rooms = this.rooms;
        if (rooms !== null) {
            const room = rooms.roomIdAt(x, y);
            if (room !== -1 && room !== this.startRoom && room !== this.threatRoom) score += this.leaveRoomBonus;
        }
        return score;
    }
}

/** Whether a runaway may cross a tile: walkable, and further than `dangerRadius` from the threat. */
function isSafeToCross(walkable : WalkableTiles, x : number, y : number, threatX : number, threatY : number, dangerRadius : number) : boolean {
    return walkable.isWalkable(x, y) && Math.hypot(x - threatX, y - threatY) > dangerRadius;
}

/**
 * Plans a getaway from a threat: floods outwards over walkable tiles (8-way, no corner clipping)
 * and picks the reachable tile that ends up furthest from the threat, with a bonus for escaping
 * into a different room. Returns the tiles to walk through as a flat [x0, y0, x1, y1, ...] list,
 * or null when there's nowhere better to go than where it already is.
 */
export function findEscape(walkable : WalkableTiles, fromX : number, fromY : number, threatX : number, threatY : number, options : EscapeOptions) : number[] | null {
    const dangerRadius = options.dangerRadius;
    const safety = new Safety(fromX, fromY, threatX, threatY, options.rooms, options.leaveRoomBonus);

    const startKey = tileKey(fromX, fromY);
    const open = new MinHeap();
    const costSoFar = new Map<number, number>();
    const cameFrom = new Map<number, number>();
    const closed = new Set<number>();
    costSoFar.set(startKey, 0);
    open.push(startKey, 0);

    let bestKey = startKey;
    let bestScore = safety.of(fromX, fromY);

    while (open.size > 0) {
        const key = open.pop();
        if (closed.has(key)) continue;
        closed.add(key);
        const x = keyX(key), y = keyY(key);
        const score = safety.of(x, y);
        if (score > bestScore) {
            bestScore = score;
            bestKey = key;
        }
        const cost = costSoFar.get(key)!;
        for (let n = 0; n < 8; n++) {
            const dx = NEIGHBOUR_X[n], dy = NEIGHBOUR_Y[n];
            const nx = x + dx, ny = y + dy;
            if (!isSafeToCross(walkable, nx, ny, threatX, threatY, dangerRadius)) continue;
            const isDiagonal = dx !== 0 && dy !== 0;
            if (isDiagonal && (!isSafeToCross(walkable, x + dx, y, threatX, threatY, dangerRadius) || !isSafeToCross(walkable, x, y + dy, threatX, threatY, dangerRadius))) continue;
            const nextCost = cost + (isDiagonal ? DIAGONAL_COST : 1);
            if (nextCost > options.range) continue;
            const neighbour = tileKey(nx, ny);
            if (closed.has(neighbour)) continue;
            if (costSoFar.has(neighbour) && costSoFar.get(neighbour)! <= nextCost) continue;
            costSoFar.set(neighbour, nextCost);
            cameFrom.set(neighbour, key);
            open.push(neighbour, nextCost);
        }
    }

    if (bestKey === startKey) return null;
    return walkBack(cameFrom, bestKey, startKey);
}
