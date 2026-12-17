/*
 * The cheapest way across a grid of tiles for a line that can't turn sharply: a toy train's track,
 * or a garden walk. It steps from tile to tile in any of eight headings, as an ordinary path does,
 * but turns by at most an eighth of a circle at each step, so it can never double back on itself
 * or come out of a corner at a sharp angle. Every turn on the way is then gentle enough, and far
 * enough from the next, to be rounded off into a sweeping curve (see sweepCorners in trainTrack.ts).
 */

/** The eight headings, clockwise from east (y runs down the screen), as a step in tiles. */
export const HEADING_X : i32[] = [1, 1, 0, -1, -1, -1, 0, 1];
export const HEADING_Y : i32[] = [0, 1, 1, 1, 0, -1, -1, -1];
/** Any heading at all, as a set of headings (one bit each). */
export const ANY_HEADING : i32 = 0xff;
const HEADINGS : i32 = 8;
/** A search's states come in four layers (see find): these bits of the layer say which. */
const JUST_TURNED : i32 = 1;
const ON_THE_WAY : i32 = 2;
const LAYERS : i32 = 4;
const DIAGONAL = Math.SQRT2;

/** The headings no more than an eighth of a turn from this one, as a set of headings (one bit each). */
export function headingsBeside(heading : number) : number {
    const h = i32(heading);
    const own : i32 = 1 << h, next : i32 = 1 << ((h + 1) % HEADINGS), before : i32 = 1 << ((h + HEADINGS - 1) % HEADINGS);
    return f64(own | next | before);
}

/** What a search can run over: a grid of tiles, row by row, 1 where the line may go. */
export interface SweepGrid {
    readonly width : number;
    readonly height : number;
    readonly open : Uint8Array;
}

/** What ending on a tile of a goal (by index), coming in heading `heading`, costs on top of the way there: Infinity where it can't end. */
export abstract class EndCost {
    abstract at(tile : number, heading : number) : number;
}

/** Where a search is heading for: any tile of a rectangle of them, in the grid's tiles (inclusive). */
export class SweepGoal {
    readonly left : number;
    readonly top : number;
    readonly right : number;
    readonly bottom : number;
    /** What ending up on each tile of the rectangle costs, or null for free everywhere. */
    endCost : EndCost | null = null;

    constructor(left : number, top : number, right : number, bottom : number) {
        this.left = left;
        this.top = top;
        this.right = right;
        this.bottom = bottom;
    }

    /** The same rectangle, with what ending up on each of its tiles costs. */
    endingBy(endCost : EndCost) : SweepGoal {
        const goal = new SweepGoal(this.left, this.top, this.right, this.bottom);
        goal.endCost = endCost;
        return goal;
    }
}

/** Which turn a line heading `heading` makes, as a bit of a tile's set of turns it mustn't make there (see SweepSearch.find). */
export function turnBit(heading : number, turn : number) : number {
    const bit : i32 = 1 << (i32(heading) * 2 + (turn === 1 ? 1 : 0));
    return f64(bit);
}

/**
 * A* over (tile, heading) pairs, everything kept in flat typed arrays and reused from one search to
 * the next: a ring line is laid a leg at a time, a few dozen legs, and has to be quick about it.
 */
export class SweepSearch {
    private readonly grid : SweepGrid;
    private readonly turnCost : number;
    private readonly settles : boolean;
    private hasJustTurnedValue : boolean = false;
    /** Cost so far and where it came from, for each (tile, heading); good only where `#seen` is this search's. */
    private readonly costs : Float64Array;
    private readonly from : Int32Array;
    private readonly seen : Uint32Array;
    private readonly done : Uint32Array;
    private search : u32 = 0;
    private heapStates : Int32Array = new Int32Array(1024);
    private heapScores : Float64Array = new Float64Array(1024);
    private heapSize : i32 = 0;

    /**
     * @param turnCost What each eighth of a turn costs on top of the step, so it keeps straight where it can.
     * @param settles Whether, after each turn on to a straight (not a diagonal) heading, it has to go a
     * step straight on before it can turn again: then any two turns are a diagonal step or two straight
     * ones apart, room for a wider curve round each.
     */
    constructor(grid : SweepGrid, turnCost : number, settles : boolean = false) {
        this.grid = grid;
        this.turnCost = turnCost;
        this.settles = settles;
        // Four times over: before and after running through somewhere on the way, each just after a turn or not (see find).
        const states = i32(grid.width * grid.height) * HEADINGS * LAYERS;
        this.costs = new Float64Array(states);
        this.from = new Int32Array(states);
        this.seen = new Uint32Array(states);
        this.done = new Uint32Array(states);
    }

    /** Whether the last way found came into its goal by a turn (so, if it settles, has to go straight on next). */
    get hasJustTurned() : boolean {
        return this.hasJustTurnedValue;
    }

    /**
     * The cheapest way from tile `start` (a tile index in the grid) to any tile of `goal`, arriving
     * heading any of `goalHeadings`, as the (tile, heading) states it steps through: `tile * 8 + heading`,
     * the goal last, the start left out. It sets off within an eighth of a turn of `heading` (the way it
     * came into the start; straight on if `hasJustTurned` and it settles), or any way at all if that's
     * -1, and if given `via`, runs through some tile of that on the way. `tileCost` is what stepping on
     * to each tile costs on top of the step, and `noTurns` (if given) the turns it mustn't make on each
     * tile (see turnBit). Null if there's no way, or none found within `limit` tiles tried.
     */
    find(start : number, heading : number, goal : SweepGoal, goalHeadings : number, tileCost : Float32Array, limit : number,
        noTurns : Uint16Array | null = null, via : SweepGoal | null = null, hasJustTurned : boolean = false) : number[] | null {
        const width = i32(this.grid.width);
        const height = i32(this.grid.height);
        const open = this.grid.open;
        const tiles = width * height;
        const from0 = i32(start), heading0 = i32(heading), headings = i32(goalHeadings);
        const costs = this.costs, from = this.from, seen = this.seen, done = this.done;
        const search = ++this.search;
        const turnCost = this.turnCost, settles = this.settles;
        // Each state's tile is counted from `tiles` times its layer: 2 until it's been through `via`, and 1 just after a turn.
        const viaToGoal = via === null ? 0 : between(via, goal);
        this.heapSize = 0;
        // A way that's got to the goal goes back in the queue as one of these, with what ending there costs.
        const ended = tiles * HEADINGS * LAYERS;
        const startX = from0 % width, startY = i32(from0 / width);
        const startsOnTheWay = via !== null && !isIn(startX, startY, via);
        const startLayer = (startsOnTheWay ? ON_THE_WAY : 0) + (settles && hasJustTurned && heading0 !== -1 ? JUST_TURNED : 0);
        for (let h = 0; h < HEADINGS; h++) {
            if (heading0 !== -1 && h !== heading0) continue;
            const state = (startLayer * tiles + from0) * HEADINGS + h;
            costs[state] = 0;
            from[state] = -1;
            seen[state] = search;
            this.push(state, guess(startX, startY, startsOnTheWay, goal, via, viaToGoal));
        }
        let tried : number = 0;
        while (this.heapSize > 0 && tried < limit) {
            const state = this.pop();
            if (state >= ended) return this.walkBack(state - ended, tiles);
            if (done[state] === search) continue;
            done[state] = search;
            const layer = i32((state >> 3) / tiles);
            const isOnTheWay = layer >= ON_THE_WAY, isJustTurned = (layer & JUST_TURNED) !== 0;
            const tile = (state >> 3) - layer * tiles, h = state & 7;
            const x = tile % width, y = i32((tile - x) / width);
            if (!isOnTheWay && isIn(x, y, goal) && (headings >> h & 1) === 1 && from[state] !== -1) {
                const ending = goal.endCost;
                if (ending === null) return this.walkBack(state, tiles);
                const endCost = ending.at(tile, h);
                if (endCost < Infinity) this.push(state + ended, costs[state] + endCost);
            }
            tried++;
            const cost = costs[state];
            const bans = noTurns === null ? 0 : i32(noTurns[tile]);
            for (let turn = -1; turn <= 1; turn++) {
                if (turn !== 0 && (isJustTurned || (bans >> (h * 2 + (turn === 1 ? 1 : 0)) & 1) === 1)) continue;
                const next = (h + turn + HEADINGS) % HEADINGS;
                const dx = HEADING_X[next], dy = HEADING_Y[next];
                const nextX = x + dx, nextY = y + dy;
                if (nextX < 0 || nextY < 0 || nextX >= width || nextY >= height) continue;
                const nextTile = nextY * width + nextX;
                if (open[nextTile] === 0) continue;
                const isDiagonal = dx !== 0 && dy !== 0;
                // No cutting a wall's corner.
                if (isDiagonal && (open[y * width + nextX] === 0 || open[nextY * width + x] === 0)) continue;
                const isStillOnTheWay = isOnTheWay && !isIn(nextX, nextY, via!);
                const nextLayer = (isStillOnTheWay ? ON_THE_WAY : 0) + (settles && turn !== 0 && !isDiagonal ? JUST_TURNED : 0);
                const nextState = (nextLayer * tiles + nextTile) * HEADINGS + next;
                if (done[nextState] === search) continue;
                const nextCost = cost + (isDiagonal ? DIAGONAL : 1) + f64(tileCost[nextTile]) + (turn === 0 ? 0 : turnCost);
                if (seen[nextState] === search && costs[nextState] <= nextCost) continue;
                seen[nextState] = search;
                costs[nextState] = nextCost;
                from[nextState] = state;
                this.push(nextState, nextCost + guess(nextX, nextY, isStillOnTheWay, goal, via, viaToGoal));
            }
        }
        return null;
    }

    /** The states the way to `state` stepped through, as (tile, heading) whatever layer they were in. */
    private walkBack(state : i32, tiles : i32) : number[] {
        const states : number[] = [];
        const layerSize = tiles * HEADINGS;
        this.hasJustTurnedValue = (i32(state / layerSize) & JUST_TURNED) !== 0;
        for (let at = state; at !== -1 && this.from[at] !== -1; at = this.from[at]) states.push(at % layerSize);
        return states.reverse();
    }

    private push(state : i32, score : number) : void {
        if (this.heapSize === this.heapStates.length) {
            const states = new Int32Array(this.heapSize * 2), scores = new Float64Array(this.heapSize * 2);
            states.set(this.heapStates);
            scores.set(this.heapScores);
            this.heapStates = states;
            this.heapScores = scores;
        }
        const states = this.heapStates, scores = this.heapScores;
        let index = this.heapSize++;
        while (index > 0) {
            const parent = (index - 1) >> 1;
            if (scores[parent] <= score) break;
            states[index] = states[parent];
            scores[index] = scores[parent];
            index = parent;
        }
        states[index] = state;
        scores[index] = score;
    }

    private pop() : i32 {
        const states = this.heapStates, scores = this.heapScores;
        const top = states[0];
        const size = --this.heapSize;
        if (size === 0) return top;
        const lastState = states[size], lastScore = scores[size];
        let index : i32 = 0;
        while (true) {
            const left = index * 2 + 1;
            if (left >= size) break;
            const right = left + 1;
            const child = right < size && scores[right] < scores[left] ? right : left;
            if (scores[child] >= lastScore) break;
            states[index] = states[child];
            scores[index] = scores[child];
            index = child;
        }
        states[index] = lastState;
        scores[index] = lastScore;
        return top;
    }
}

/** The least a way on from (x, y) could cost: through `via` first while it's still on the way there. */
function guess(x : number, y : number, isOnTheWay : boolean, goal : SweepGoal, via : SweepGoal | null, viaToGoal : number) : number {
    return isOnTheWay && via !== null ? toward(x, y, via) + viaToGoal : toward(x, y, goal);
}

function isIn(x : number, y : number, goal : SweepGoal) : boolean {
    return x >= goal.left && x <= goal.right && y >= goal.top && y <= goal.bottom;
}

/** The cost of an unobstructed walk from the nearest tile of one goal to the nearest of another. */
function between(from : SweepGoal, to : SweepGoal) : number {
    const dx = Math.max(Math.max(to.left - from.right, 0), from.left - to.right), dy = Math.max(Math.max(to.top - from.bottom, 0), from.top - to.bottom);
    return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
}

/**
 * The cost of an unobstructed walk with eight-way steps from a tile to the nearest of a goal's: never
 * more than any real way there.
 */
function toward(fromX : number, fromY : number, goal : SweepGoal) : number {
    const dx = Math.max(Math.max(goal.left - fromX, 0), fromX - goal.right), dy = Math.max(Math.max(goal.top - fromY, 0), fromY - goal.bottom);
    return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
}
