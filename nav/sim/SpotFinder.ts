import { Random } from '../../contract/math/random';
import { IVector } from '../../contract/world/IVector';
import { ChunkSource } from '../../sim/world/ChunkStreamer';
import { ChunkData } from '../../contract/world/chunk';
import { TILE_SIZE } from '../../contract/world/constants';
import { TileMap } from '../../sim/world/TileMap';
import { TileType } from '../../contract/world/TileType';
import { Vector } from '../../sim/geometry/Vector';
import { sortStably } from '../../sim/util/sortStably';

/** The most tiles a walk search looks at before it gives up (the default `limit`). */
export const MAX_SEARCHED_TILES : number = 9000;
const FALLBACK_MIN_DISTANCE : number = 240;
const SPOT_KEY_ROWS : number = 65536;

/** Picks somewhere to go: a spot between two walking distances from a point, and clear of the spots to avoid. */
export interface SpotFinder {
    find(from : IVector, minDistance : number, maxDistance : number, avoid : readonly IVector[], minGap : number) : IVector | null;
}

/** A chunk that knows the middle of each of its rooms, as world x, y pairs: the spots a ReachableSpotFinder picks from. */
export class ChunkWithRoomSpots extends ChunkData {
    roomSpots : Float32Array = new Float32Array(0);
}

/** Where a ReachableSpotFinder looks in a chunk: the middle of each of its rooms, as world x, y pairs. A game whose chunks keep them names its own. */
export abstract class RoomSpotsIn<D extends ChunkData> {
    abstract roomSpotsOf(chunk : D) : Float32Array;
}

/** The room spots a ChunkWithRoomSpots keeps. */
export class KeptRoomSpots extends RoomSpotsIn<ChunkWithRoomSpots> {
    roomSpotsOf(chunk : ChunkWithRoomSpots) : Float32Array {
        return chunk.roomSpots;
    }
}

/** Says whether a point is in view (on screen, say), for a search after somewhere out of sight: a small named class beside the searcher. */
export interface InView {
    isInView(point : IVector) : boolean;
}

/** Says which tiles look walkable but can't be walked through right now, e.g. a locked door. */
export interface TileBlockers {
    isBlocked(tileX : number, tileY : number) : boolean;
}

/**
 * The key walkingSteps uses for a tile: x in the high part, y in the low. Not the same packing as
 * pathfinding's tileKey, so the two never mix.
 */
export const spotKey = (x : number, y : number) : number => x * SPOT_KEY_ROWS + y;

/**
 * How many steps it takes to walk from a tile to every tile reachable from it, through floors
 * and doors but never through walls, nor any floor or door `isBlocked` turns away. Keyed by spotKey.
 */
export function walkingSteps<D extends ChunkData>(tileMap : TileMap<D>, fromX : number, fromY : number, limit : number = MAX_SEARCHED_TILES, blockers : TileBlockers | null = null) : Map<number, number> {
    const steps = new Map<number, number>();
    const queueX : number[] = [fromX], queueY : number[] = [fromY];
    steps.set(spotKey(fromX, fromY), 0);
    for (let head = 0; head < queueX.length && steps.size < limit; head++) {
        const x = queueX[head], y = queueY[head];
        const nextStep = steps.get(spotKey(x, y))! + 1;
        for (let side = 0; side < 4; side++) {
            const nx = x + (side === 0 ? 1 : side === 1 ? -1 : 0);
            const ny = y + (side === 2 ? 1 : side === 3 ? -1 : 0);
            const key = spotKey(nx, ny);
            if (steps.has(key)) continue;
            const tile = tileMap.tileAt(nx, ny);
            if (tile !== TileType.FLOOR && tile !== TileType.DOOR) continue;
            if (blockers !== null && blockers.isBlocked(nx, ny)) continue;
            steps.set(key, nextStep);
            queueX.push(nx);
            queueY.push(ny);
        }
    }
    return steps;
}

export function reachableTiles<D extends ChunkData>(tileMap : TileMap<D>, fromX : number, fromY : number, limit : number = MAX_SEARCHED_TILES,
    blockers : TileBlockers | null = null) : Map<number, number> {
    return walkingSteps<D>(tileMap, fromX, fromY, limit, blockers);
}

/** What a ReachableSpotFinder keeps to. Nothing ruled out or preferred, as it is: a game extends it with its own. */
export class SpotRules implements TileBlockers {
    /** Tiles that can't be got through yet (locked doors), so spots behind them don't count as reachable. */
    isBlocked(tileX : number, tileY : number) : boolean {
        return false;
    }

    /** Spots nobody may hide at, e.g. in a room that's no place to wait about in. They're never found. */
    isOffLimits(point : IVector) : boolean {
        return false;
    }

    /** Spots to pick over the rest when there are any, e.g. ones in the part of the world opened last. */
    prefers(point : IVector) : boolean {
        return false;
    }

    /** While this says so, nothing is found at all, e.g. until the player is in the part of the world the spot should be in. */
    holdsOff() : boolean {
        return false;
    }

    /**
     * When this says so, only a preferred spot a proper walk away will do: with none in reach, nothing
     * is found (yet). Once it stops saying so, anything goes, so the search can't come up empty forever.
     */
    requiresPreferred() : boolean {
        return false;
    }
}

/** A preferred spot in range is picked from the farthest of them: one in this many (the farthest third). */
const FAR_ONE_IN : number = 3;

class Candidate implements IVector {
    x! : number;
    y! : number;
    distance! : number;
}

/** Farthest first. */
function byDistanceDown(a : Candidate, b : Candidate) : i32 {
    return b.distance > a.distance ? 1 : b.distance < a.distance ? -1 : 0;
}

export class ReachableSpotFinder<D extends ChunkData> implements SpotFinder {
    private chunks : ChunkSource<D>;
    private tileMap : TileMap<D>;
    private roomSpots : RoomSpotsIn<D>;
    private random : Random;
    private rules : SpotRules;

    constructor(chunks : ChunkSource<D>, tileMap : TileMap<D>, roomSpots : RoomSpotsIn<D>, random : Random, rules : SpotRules = new SpotRules()) {
        this.chunks = chunks;
        this.tileMap = tileMap;
        this.roomSpots = roomSpots;
        this.random = random;
        this.rules = rules;
    }

    /**
     * A room centre that can be walked to, between minDistance and maxDistance away on foot, and at
     * least minGap (as the crow flies) from every spot to avoid. Falls back to the farthest
     * walk available when nothing is in range.
     *
     * When there are preferred spots, one of them is picked instead, far rather than near: one of
     * the farthest in range if it can be, else the first one beyond the range, else the farthest of
     * the closer ones (but not right next to `from`). Only when nothing else at all will do, and a
     * preferred spot isn't insisted on, is one right next to it used.
     */
    find(from : IVector, minDistance : number, maxDistance : number, avoid : readonly IVector[], minGap : number) : IVector | null {
        const rules = this.rules;
        if (rules.holdsOff()) return null;
        const reached = reachableTiles<D>(this.tileMap, Math.floor(from.x / TILE_SIZE), Math.floor(from.y / TILE_SIZE),
            MAX_SEARCHED_TILES, rules);
        const inRange : IVector[] = [];
        let farthest : IVector | null = null;
        let farthestDistance : number = FALLBACK_MIN_DISTANCE;
        const preferredInRange : Candidate[] = [];
        let preferredBeyond : Candidate | null = null;
        let preferredCloser : Candidate | null = null;
        let preferredRightThere : Candidate | null = null;
        const relaxedMin = Math.min(minDistance, FALLBACK_MIN_DISTANCE);
        const chunks = this.chunks.chunks();
        for (let c = 0; c < chunks.length; c++) {
            const spots = this.roomSpots.roomSpotsOf(chunks[c]);
            for (let i = 0; i < spots.length; i += 2) {
                const x = f64(spots[i]), y = f64(spots[i + 1]);
                const key = spotKey(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
                if (!reached.has(key)) continue;
                if (isNearAny(x, y, avoid, minGap)) continue;
                const spot : Candidate = { x, y, distance: reached.get(key)! * TILE_SIZE };
                if (rules.isOffLimits(spot)) continue;
                const distance = spot.distance;
                if (rules.prefers(spot)) {
                    if (distance >= minDistance && distance <= maxDistance) {
                        preferredInRange.push(spot);
                    } else if (distance > maxDistance) {
                        if (preferredBeyond === null || distance < preferredBeyond.distance) preferredBeyond = spot;
                    } else if (distance >= relaxedMin) {
                        if (preferredCloser === null || distance > preferredCloser.distance) preferredCloser = spot;
                    } else if (preferredRightThere === null || distance > preferredRightThere.distance) {
                        preferredRightThere = spot;
                    }
                }
                if (distance >= minDistance && distance <= maxDistance) {
                    inRange.push(new Vector(x, y));
                } else if (distance > farthestDistance) {
                    farthestDistance = distance;
                    farthest = new Vector(x, y);
                }
            }
        }
        if (preferredInRange.length > 0) {
            sortStably(preferredInRange, byDistanceDown);
            return pointOf(preferredInRange[i32(Math.floor(this.random.next() * Math.ceil(f64(preferredInRange.length) / FAR_ONE_IN)))]);
        }
        const preferred = preferredBeyond !== null ? preferredBeyond : preferredCloser;
        if (preferred !== null) return pointOf(preferred);
        if (rules.requiresPreferred()) return null;
        if (preferredRightThere !== null) return pointOf(preferredRightThere);
        if (inRange.length > 0) {
            return inRange[i32(Math.floor(this.random.next() * inRange.length))];
        }
        return farthest;
    }
}

function pointOf(spot : Candidate) : IVector {
    return new Vector(spot.x, spot.y);
}

/** An unseen floor spot offscreenSpot might pick, and how far it is to walk to. */
class WalkSpot implements IVector {
    x! : number;
    y! : number;
    walk! : number;
}

/** Farthest walk first. */
function byWalkDown(a : WalkSpot, b : WalkSpot) : i32 {
    return b.walk > a.walk ? 1 : b.walk < a.walk ? -1 : 0;
}

function isNearAny(x : number, y : number, avoid : readonly IVector[], minGap : number) : boolean {
    for (let i = 0; i < avoid.length; i++) {
        if (Math.hypot(avoid[i].x - x, avoid[i].y - y) < minGap) return true;
    }
    return false;
}

/**
 * A floor spot out of sight (out of `view`), picked by how far it is to walk from `from` rather than
 * as the crow flies, so a spot just the other side of a wall doesn't count as close. Somewhere
 * for a visitor to step in from (preferFar = false) or walk off to (preferFar = true). If nothing
 * is within the walking range, the nearest unseen spot past the minimum is used instead. Floor
 * `isBlocked` turns away (e.g. somewhere the visitor won't go) is never walked through nor picked.
 */
export function offscreenSpot<D extends ChunkData>(chunks : ChunkSource<D>, tileMap : TileMap<D>, from : IVector, view : InView,
    minWalk : number, maxWalk : number, preferFar : boolean, random : Random, blockers : TileBlockers | null = null) : IVector | null {
    const steps = walkingSteps<D>(tileMap, Math.floor(from.x / TILE_SIZE), Math.floor(from.y / TILE_SIZE), MAX_SEARCHED_TILES, blockers);
    const inRange : WalkSpot[] = [];
    let fallback : WalkSpot | null = null;
    const loaded = chunks.chunks();
    for (let c = 0; c < loaded.length; c++) {
        const floor = loaded[c].openFloor;
        for (let i = 0; i < floor.length; i += 2) {
            const x = f64(floor[i]), y = f64(floor[i + 1]);
            const key = spotKey(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
            if (!steps.has(key)) continue;
            const walk = steps.get(key)! * TILE_SIZE;
            if (walk < minWalk) continue;
            const spot : WalkSpot = { x, y, walk };
            if (view.isInView(spot)) continue;
            if (walk <= maxWalk) {
                inRange.push(spot);
            } else if (fallback === null || walk < fallback.walk) {
                fallback = spot;
            }
        }
    }
    if (inRange.length === 0) {
        return fallback === null ? null : new Vector(fallback.x, fallback.y);
    }
    if (preferFar) {
        sortStably(inRange, byWalkDown);
        const best = inRange[i32(Math.floor(random.next() * Math.ceil(f64(inRange.length) / 4)))];
        return new Vector(best.x, best.y);
    }
    const chosen = inRange[i32(Math.floor(random.next() * inRange.length))];
    return new Vector(chosen.x, chosen.y);
}
