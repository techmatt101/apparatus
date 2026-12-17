import { TILE_SIZE } from '../../contract/world/constants';
import { ChunkData } from '../../contract/world/chunk';
import { TileMap } from '../../sim/world/TileMap';
import { Polygon } from './Polygon';

const CORNER_RAY_OFFSET : number = 0.00001;
const SAME_ANGLE : number = 1e-9;
const RIM_RAY_COUNT : i32 = 24;
const FULL_TURN : number = Math.PI * 2;
/** How far past a wall a ray's end is put, so the wall's lit face is inside what's lit. */
const LIT_SURFACE_DEPTH : number = 16;
const FIRST_RAY_CAPACITY : i32 = 1024;
const FEWEST_ARC_RIM_RAYS : i32 = 2;
const FULL_CIRCLE_HALF_ANGLE : number = Math.PI;
const INSERTION_SORT_SIZE : i32 = 16;

/** How a wall corner looks from a light (`cornerSight`). */
export enum CornerSight {
    /** Behind its own wall: no ray is aimed at it. */
    HIDDEN,
    /** Faced square on: one ray, which stops at it. */
    FACED,
    /** Seen along one of its walls: two rays, just either side, so one stops and one goes past. */
    GRAZED,
}

/** Which way a cone of light points and how wide it is (either side of its middle, in radians). A full circle is π. */
export class LightArc {
    direction : number;
    halfAngle : number;

    constructor(direction : number = 0, halfAngle : number = FULL_CIRCLE_HALF_ANGLE) {
        this.direction = direction;
        this.halfAngle = halfAngle;
    }
}

/**
 * How a wall corner (a vertex of the tile grid, in the world) looks from a light `towards` it (from the light to it): hidden
 * if the tile on the light's side of it is solid, grazed if exactly one of the two tiles beside that one is (or if it is
 * straight along a grid line, to be safe), and faced otherwise.
 */
export function cornerSight<D extends ChunkData>(tileMap : TileMap<D>, cornerX : number, cornerY : number, towardsX : number, towardsY : number) : CornerSight {
    if (towardsX === 0 || towardsY === 0) return CornerSight.GRAZED;
    const vertexX = i32(Math.round(cornerX / TILE_SIZE)), vertexY = i32(Math.round(cornerY / TILE_SIZE));
    const behindX = towardsX > 0 ? vertexX - 1 : vertexX;
    const behindY = towardsY > 0 ? vertexY - 1 : vertexY;
    const aheadX = towardsX > 0 ? vertexX : vertexX - 1;
    const aheadY = towardsY > 0 ? vertexY : vertexY - 1;
    if (tileMap.isSolidTile(behindX, behindY)) return CornerSight.HIDDEN;
    const isOneSideOpen = tileMap.isSolidTile(aheadX, behindY) !== tileMap.isSolidTile(behindX, aheadY);
    return isOneSideOpen ? CornerSight.GRAZED : CornerSight.FACED;
}

/**
 * Works out what a light lights: a polygon of the points its rays reach, by angle. Rays go at the wall corners within its
 * radius it can see (`cornerSight`) and round its rim (24 all round, or as many across a cone's arc, which starts from the
 * light itself), each stopping a little past the wall it hits or at the radius. Its angles are kept between calls, so it
 * allocates nothing once grown.
 */
export class VisibilityPolygons {
    /** Each ray's turn from the arc's middle, `angleCount` of them in use. */
    private angles : Float64Array = new Float64Array(FIRST_RAY_CAPACITY);
    private angleCount : i32 = 0;
    private arcDirection : number = 0;
    private arcHalfAngle : number = FULL_CIRCLE_HALF_ANGLE;

    /**
     * Fills `polygon` with what a light at (originX, originY) reaching `radius` lights, all round or across `arc`, and returns
     * it. A cone's polygon starts with the light itself.
     */
    compute<D extends ChunkData>(tileMap : TileMap<D>, originX : number, originY : number, radius : number, arc : LightArc | null, polygon : Polygon) : Polygon {
        const hasArc = arc !== null;
        const direction = hasArc ? arc!.direction : 0;
        const halfAngle = hasArc ? arc!.halfAngle : FULL_CIRCLE_HALF_ANGLE;
        this.arcDirection = hasArc ? direction : 0;
        this.arcHalfAngle = hasArc ? Math.min(halfAngle, FULL_CIRCLE_HALF_ANGLE) : FULL_CIRCLE_HALF_ANGLE;
        const isCone = this.arcHalfAngle < FULL_CIRCLE_HALF_ANGLE;
        this.angleCount = 0;
        this.aimAtCornersNear(tileMap, originX, originY, radius);
        if (isCone) {
            this.addArcRim();
        } else {
            for (let i = 0; i < RIM_RAY_COUNT; i++) {
                this.addAngle(-Math.PI + (f64(i) / f64(RIM_RAY_COUNT)) * FULL_TURN);
            }
        }
        this.sortAngles(0, this.angleCount - 1);
        const rayCount = this.countDistinct();
        const originPoints : i32 = isCone ? 1 : 0;
        polygon.clear();
        polygon.reserve((rayCount + originPoints) * 2);
        if (isCone) {
            polygon.add(originX, originY);
        }
        const angles = this.angles;
        let previous : number = -Infinity;
        for (let i = 0; i < this.angleCount; i++) {
            const turn = angles[i];
            if (turn - previous <= SAME_ANGLE) continue;
            previous = turn;
            const angle = this.arcDirection + turn;
            const directionX = Math.cos(angle), directionY = Math.sin(angle);
            const hitDistance = tileMap.raycast(originX, originY, directionX, directionY, radius);
            const distance = hitDistance < radius ? Math.min(hitDistance + LIT_SURFACE_DEPTH, radius) : radius;
            polygon.add(originX + directionX * distance, originY + directionY * distance);
        }
        return polygon;
    }

    private aimAtCornersNear<D extends ChunkData>(tileMap : TileMap<D>, originX : number, originY : number, radius : number) : void {
        const radiusSquared = radius * radius;
        const nearby = tileMap.chunksNear(originX, originY, radius);
        for (let c = 0; c < nearby.length; c++) {
            const corners = nearby[c].corners;
            for (let i = 0; i < corners.length; i += 2) {
                const cornerX : number = corners[i], cornerY : number = corners[i + 1];
                const towardsX = cornerX - originX, towardsY = cornerY - originY;
                if (towardsX * towardsX + towardsY * towardsY <= radiusSquared) {
                    this.aimAtCorner(tileMap, cornerX, cornerY, towardsX, towardsY);
                }
            }
        }
    }

    private aimAtCorner<D extends ChunkData>(tileMap : TileMap<D>, cornerX : number, cornerY : number, towardsX : number, towardsY : number) : void {
        const sight = cornerSight<D>(tileMap, cornerX, cornerY, towardsX, towardsY);
        if (sight === CornerSight.HIDDEN) return;
        const angle = Math.atan2(towardsY, towardsX);
        if (sight === CornerSight.GRAZED) {
            this.addAngle(angle - CORNER_RAY_OFFSET);
            this.addAngle(angle + CORNER_RAY_OFFSET);
        } else {
            this.addAngle(angle);
        }
    }

    private addArcRim() : void {
        const arcHalfAngle = this.arcHalfAngle;
        const rimRays = i32(Math.max(FEWEST_ARC_RIM_RAYS, Math.ceil(f64(RIM_RAY_COUNT) * (2 * arcHalfAngle) / FULL_TURN) + 1));
        for (let i = 0; i < rimRays; i++) {
            this.addAngle(this.arcDirection - arcHalfAngle + (f64(i) / f64(rimRays - 1)) * 2 * arcHalfAngle);
        }
    }

    /** An angle as a turn from the arc's middle, between -π and π. */
    private turnFromArcCentre(angle : number) : number {
        const turn = angle - this.arcDirection;
        return turn - FULL_TURN * Math.floor((turn + Math.PI) / FULL_TURN);
    }

    /** Adds a ray at this angle if it's within the arc, growing the angles (doubling) if they're full. */
    private addAngle(angle : number) : void {
        const turn = this.turnFromArcCentre(angle);
        if (Math.abs(turn) > this.arcHalfAngle + SAME_ANGLE) return;
        if (this.angleCount === this.angles.length) {
            const grown = new Float64Array(this.angles.length * 2);
            const angles = this.angles;
            for (let i = 0; i < angles.length; i++) grown[i] = angles[i];
            this.angles = grown;
        }
        this.angles[this.angleCount++] = turn;
    }

    private countDistinct() : i32 {
        const angles = this.angles;
        let count : i32 = 0;
        let previous : number = -Infinity;
        for (let i = 0; i < this.angleCount; i++) {
            if (angles[i] - previous > SAME_ANGLE) {
                count++;
                previous = angles[i];
            }
        }
        return count;
    }

    /** Sorts the angles from `low` to `high` (both kept) ascending: quicksort down to short runs, then insertion sort. */
    private sortAngles(low : i32, high : i32) : void {
        const angles = this.angles;
        while (high - low > INSERTION_SORT_SIZE) {
            const pivot = this.medianOfThree(low, (low + high) >>> 1, high);
            let left = low, right = high;
            while (left <= right) {
                while (angles[left] < pivot) left++;
                while (angles[right] > pivot) right--;
                if (left <= right) {
                    const held = angles[left];
                    angles[left] = angles[right];
                    angles[right] = held;
                    left++;
                    right--;
                }
            }
            if (right - low < high - left) {
                this.sortAngles(low, right);
                low = left;
            } else {
                this.sortAngles(left, high);
                high = right;
            }
        }
        this.insertionSortAngles(low, high);
    }

    private medianOfThree(a : i32, b : i32, c : i32) : number {
        const angles = this.angles;
        const first = angles[a], middle = angles[b], last = angles[c];
        if (first < middle) {
            if (middle < last) return middle;
            return first < last ? last : first;
        }
        if (first < last) return first;
        return middle < last ? last : middle;
    }

    private insertionSortAngles(low : i32, high : i32) : void {
        const angles = this.angles;
        for (let i = low + 1; i <= high; i++) {
            const value = angles[i];
            let j = i - 1;
            while (j >= low && angles[j] > value) {
                angles[j + 1] = angles[j];
                j--;
            }
            angles[j + 1] = value;
        }
    }
}
