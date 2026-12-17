import { describe, expect, it } from 'vitest';
import { CornerSight, LightArc, VisibilityPolygons, cornerSight } from './visibility';
import { Polygon } from './Polygon';
import { anglesOf, floatsOf, isInsidePolygon, OPEN_SPOT, openRows, roomsWithPillars } from './testing/lightFixtures';
import { chunksFromRows, type RowsChunk } from '../../mapgen/sim/testing/chunkFixtures';
import { TILE_SIZE } from '../../contract/world/constants';
import { TileMap } from '../../sim/world/TileMap';

const roomWithPillar = [
    '###########',
    '#.........#',
    '#.........#',
    '#.........#',
    '#...#.....#',
    '#.........#',
    '#.........#',
    '#.........#',
    '###########',
];
const LEFT_OF_PILLAR_X = 1.5 * TILE_SIZE;
const LEFT_OF_PILLAR_Y = 4.5 * TILE_SIZE;
const RIM_RAYS = 24;
const CONE_ORIGIN_FLOATS = 2;

const pillarMap = new TileMap(chunksFromRows(roomWithPillar));

function sightOf(vertexX : number, vertexY : number) : CornerSight {
    const x = vertexX * TILE_SIZE, y = vertexY * TILE_SIZE;
    return cornerSight(pillarMap, x, y, x - LEFT_OF_PILLAR_X, y - LEFT_OF_PILLAR_Y);
}

function visibleFrom(tileMap : TileMap<RowsChunk>, x : number, y : number, radius : number, arc : LightArc | null = null) : Polygon {
    return new VisibilityPolygons().compute(tileMap, x, y, radius, arc, new Polygon());
}

describe('cornerSight', () => {
    it('grazes the near corners of a pillar, where its shadow starts', () => {
        expect(sightOf(4, 4)).toBe(CornerSight.GRAZED);
        expect(sightOf(4, 5)).toBe(CornerSight.GRAZED);
    });

    it('cannot see the far corners of a pillar past the pillar itself', () => {
        expect(sightOf(5, 4)).toBe(CornerSight.HIDDEN);
        expect(sightOf(5, 5)).toBe(CornerSight.HIDDEN);
    });

    it('faces the inside corners of the room', () => {
        expect(sightOf(1, 1)).toBe(CornerSight.FACED);
        expect(sightOf(10, 8)).toBe(CornerSight.FACED);
    });

    it('treats a corner straight along a grid line as grazed, to be safe', () => {
        expect(cornerSight(pillarMap, 4 * TILE_SIZE, 4 * TILE_SIZE, 0, 10)).toBe(CornerSight.GRAZED);
    });
});

describe('VisibilityPolygons', () => {
    it('casts two rays past grazed corners, one at faced corners, none at hidden ones, plus the rim', () => {
        const tileMap = new TileMap(chunksFromRows(roomWithPillar));
        const polygon = visibleFrom(tileMap, LEFT_OF_PILLAR_X, LEFT_OF_PILLAR_Y, 900);
        const grazedRays = 2 * 2, facedRays = 4;
        expect(polygon.pointCount).toBe(grazedRays + facedRays + RIM_RAYS);
    });

    it('casts a sharp shadow behind a pillar', () => {
        const tileMap = new TileMap(chunksFromRows(roomWithPillar));
        const polygon = visibleFrom(tileMap, LEFT_OF_PILLAR_X, LEFT_OF_PILLAR_Y, 900);
        expect(isInsidePolygon(polygon, 300, 130)).toBe(true);
        expect(isInsidePolygon(polygon, 300, 150)).toBe(false);
        expect(isInsidePolygon(polygon, 300, 228)).toBe(false);
        expect(isInsidePolygon(polygon, 300, 248)).toBe(true);
        expect(isInsidePolygon(polygon, 380, 189)).toBe(false);
    });

    it('casts the same rays however many times it is asked', () => {
        const tileMap = new TileMap(chunksFromRows(roomsWithPillars()));
        const visibility = new VisibilityPolygons(), polygon = new Polygon();
        const first = floatsOf(visibility.compute(tileMap, OPEN_SPOT.x, OPEN_SPOT.y, 500, null, polygon));
        visibility.compute(tileMap, OPEN_SPOT.x + 300, OPEN_SPOT.y, 600, new LightArc(1, 0.5), polygon);
        expect(floatsOf(visibility.compute(tileMap, OPEN_SPOT.x, OPEN_SPOT.y, 500, null, polygon))).toEqual(first);
        expect(floatsOf(visibleFrom(tileMap, OPEN_SPOT.x, OPEN_SPOT.y, 500))).toEqual(first);
    });

    it('stops at walls, reaching slightly into the lit surface', () => {
        const tileMap = new TileMap(chunksFromRows(['#####', '#...#', '#...#', '#...#', '#####']));
        const origin = 2.5 * TILE_SIZE;
        const polygon = visibleFrom(tileMap, origin, origin, 900);
        const points = polygon.points;
        for (let i = 0; i < polygon.floats; i += 2) {
            const distanceFromCentre = Math.max(Math.abs(points[i] - origin), Math.abs(points[i + 1] - origin));
            expect(distanceFromCentre).toBeGreaterThanOrEqual(1.5 * TILE_SIZE - 0.001);
            expect(distanceFromCentre).toBeLessThanOrEqual(1.5 * TILE_SIZE + 16.001);
        }
    });

    it('returns points ordered by angle, all within the light radius', () => {
        const tileMap = new TileMap(chunksFromRows(roomsWithPillars()));
        const radius = 900;
        const polygon = visibleFrom(tileMap, OPEN_SPOT.x, OPEN_SPOT.y, radius);
        expect(polygon.floats).toBeGreaterThan(0);
        const angles = anglesOf(polygon, 0, OPEN_SPOT.x, OPEN_SPOT.y);
        let wraps = 0;
        for (let i = 1; i < angles.length; i++) {
            if (angles[i] < angles[i - 1] - 1e-6) {
                wraps++;
                expect(angles[i - 1] - angles[i]).toBeGreaterThan(Math.PI);
            }
        }
        expect(wraps).toBeLessThanOrEqual(1);
        const points = polygon.points;
        for (let i = 0; i < polygon.floats; i += 2) {
            expect(Math.hypot(points[i] - OPEN_SPOT.x, points[i + 1] - OPEN_SPOT.y)).toBeLessThanOrEqual(radius + 0.01);
        }
    });

    it('lights a full circle in open space', () => {
        const tileMap = new TileMap(chunksFromRows(openRows(64)));
        const polygon = visibleFrom(tileMap, 1344, 1344, 300);
        const points = polygon.points;
        for (let i = 0; i < polygon.floats; i += 2) {
            expect(Math.hypot(points[i] - 1344, points[i + 1] - 1344)).toBeCloseTo(300, 3);
        }
    });

    it('limits a cone of light to its arc, starting from the light itself', () => {
        const tileMap = new TileMap(chunksFromRows(roomWithPillar));
        const polygon = visibleFrom(tileMap, LEFT_OF_PILLAR_X, LEFT_OF_PILLAR_Y, 900, new LightArc(0, 0.4));
        expect(polygon.points[0]).toBe(LEFT_OF_PILLAR_X);
        expect(polygon.points[1]).toBe(LEFT_OF_PILLAR_Y);
        const angles = anglesOf(polygon, CONE_ORIGIN_FLOATS, LEFT_OF_PILLAR_X, LEFT_OF_PILLAR_Y);
        for (const angle of angles) expect(Math.abs(angle)).toBeLessThanOrEqual(0.4 + 1e-6);
        expect(Math.abs(angles[0] - -0.4)).toBeLessThan(0.000005);
        expect(Math.abs(angles[angles.length - 1] - 0.4)).toBeLessThan(0.000005);
        const fullCircle = visibleFrom(tileMap, LEFT_OF_PILLAR_X, LEFT_OF_PILLAR_Y, 900);
        expect(polygon.floats).toBeLessThan(fullCircle.floats);
    });

    it('wraps a cone aimed straight behind across the turn of the circle', () => {
        const tileMap = new TileMap(chunksFromRows(openRows(32)));
        const polygon = visibleFrom(tileMap, 672, 672, 300, new LightArc(Math.PI, 0.3));
        const angles = anglesOf(polygon, CONE_ORIGIN_FLOATS, 672, 672);
        for (const angle of angles) expect(Math.abs(Math.abs(angle) - Math.PI)).toBeLessThanOrEqual(0.3 + 1e-6);
        expect(angles.length).toBeGreaterThanOrEqual(2);
    });
});
