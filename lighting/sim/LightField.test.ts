import { describe, expect, it } from 'vitest';
import { LightField } from './LightField';
import { Polygon } from './Polygon';
import { LightArc, VisibilityPolygons } from './visibility';
import { LIGHT_DEBUG_COLOUR, Light, LightCone, NEVER_COMPUTED, SIGHT_DEBUG_COLOUR } from './Light';
import { floatsOf } from './testing/lightFixtures';
import { ChunkMasks } from '../../masks/sim/ChunkMasks';
import { DebugShapeAt, DebugShapeKind, DebugShapeList } from '../../contract/frame/DebugShapeList';
import { TileType } from '../../contract/world/TileType';
import { Point } from '../../sim/geometry/Point';
import { Vector } from '../../sim/geometry/Vector';
import { TileMap } from '../../sim/world/TileMap';
import { chunksFromRows, type RowsChunk } from '../../mapgen/sim/testing/chunkFixtures';

const RAY_ALPHA = 0.2;
const OPAQUE = 1;

/** Masks that keep each polygon they're asked to reveal, and reveal nothing. */
class RevealCountingMasks extends ChunkMasks<RowsChunk> {
    revealed : Polygon[] = [];

    reveal(points : Float32Array, floats : number) {
        const copy = new Polygon();
        for (let i = 0; i < floats; i += 2) copy.add(points[i], points[i + 1]);
        this.revealed.push(copy);
    }
}

function singleRowMap() : TileMap<RowsChunk> {
    return new TileMap(chunksFromRows(['....']));
}

function visibleFloats(tileMap : TileMap<RowsChunk>, x : number, y : number, radius : number, arc : LightArc | null) : number[] {
    return floatsOf(new VisibilityPolygons().compute(tileMap, x, y, radius, arc, new Polygon()));
}

function shapeValue(debug : DebugShapeList, shape : number, at : DebugShapeAt) : number {
    return debug.numberAt(shape, at);
}

function countShapes(debug : DebugShapeList, kind : DebugShapeKind) : number {
    let count = 0;
    for (let i = 0; i < debug.count; i++) {
        if (shapeValue(debug, i, DebugShapeAt.KIND) === kind) count++;
    }
    return count;
}

function countLinesFrom(debug : DebugShapeList, x : number, y : number) : number {
    let count = 0;
    for (let i = 0; i < debug.count; i++) {
        if (shapeValue(debug, i, DebugShapeAt.KIND) !== DebugShapeKind.LINE) continue;
        if (shapeValue(debug, i, DebugShapeAt.A) === x && shapeValue(debug, i, DebugShapeAt.B) === y) count++;
    }
    return count;
}

/** The colour and alpha of each run of shapes drawn alike. */
function strokeRuns(debug : DebugShapeList) : { colours : number[]; alphas : number[] } {
    const colours : number[] = [], alphas : number[] = [];
    for (let i = 0; i < debug.count; i++) {
        const colour = shapeValue(debug, i, DebugShapeAt.COLOUR), alpha = shapeValue(debug, i, DebugShapeAt.ALPHA);
        const last = colours.length - 1;
        if (last >= 0 && colours[last] === colour && alphas[last] === alpha) continue;
        colours.push(colour);
        alphas.push(alpha);
    }
    return { colours, alphas };
}

describe('LightField', () => {
    it('recomputes each light only when that light moves or the tiles change', () => {
        const tileMap = new TileMap(chunksFromRows(['....', '....']));
        const field = new LightField(tileMap);
        const sightLight = new Light(new Vector(10, 10), 900);
        const coneLight = new Light(new Vector(50, 50), 650);
        field.setLights([sightLight, coneLight]);

        field.update(1);
        field.update(1);
        expect(field.version).toBe(2);

        sightLight.pos.x += 0.2;
        field.update(1);
        expect(field.version).toBe(2);
        expect(sightLight.litArea.x).toBe(10);

        sightLight.pos.x += 5;
        field.update(1);
        expect(field.version).toBe(3);
        expect(sightLight.litArea.x).toBeCloseTo(15.2, 9);

        tileMap.setTile(1, 1, TileType.WALL);
        field.update(1);
        expect(field.version).toBe(5);
        expect(sightLight.litArea.tileMapVersion).toBe(tileMap.version);
        expect(coneLight.litArea.tileMapVersion).toBe(tileMap.version);
    });

    it('changes version only when a lit area is recomputed', () => {
        const field = new LightField(singleRowMap());
        const light = new Light(new Vector(10, 10), 900);
        field.setLights([light]);
        field.update(1);
        const afterFirst = field.version;
        field.update(1);
        expect(field.version).toBe(afterFirst);
        light.pos.x += 5;
        field.update(1);
        expect(field.version).toBeGreaterThan(afterFirst);
    });

    it('keeps the area each light reaches, around where it was computed', () => {
        const tileMap = singleRowMap();
        const field = new LightField(tileMap);
        const light = new Light(new Vector(10, 12), 900);
        field.setLights([light]);
        expect(light.litArea.tileMapVersion).toBe(NEVER_COMPUTED);
        expect(light.litArea.polygon.floats).toBe(0);
        field.update(1);
        const area = light.litArea;
        expect(area.x).toBe(10);
        expect(area.y).toBe(12);
        expect(area.radius).toBe(900);
        expect(area.tileMapVersion).toBe(tileMap.version);
        expect(floatsOf(area.polygon)).toEqual(visibleFloats(tileMap, 10, 12, 900, null));
    });

    it('reveals the masks with what a sight light sees, only when its view changes', () => {
        const chunks = chunksFromRows(['....']);
        const tileMap = new TileMap(chunks);
        const masks = new RevealCountingMasks(chunks);
        const field = new LightField(tileMap, masks);
        const eyes = new Light(new Vector(10, 10), 900).asSight();
        field.setLights([eyes, new Light(new Vector(50, 50), 650)]);
        field.update(1);
        field.update(1);
        expect(masks.revealed).toHaveLength(1);
        expect(floatsOf(masks.revealed[0])).toEqual(visibleFloats(tileMap, 10, 10, 900, null));
        eyes.pos.x += 5;
        field.update(1);
        expect(masks.revealed).toHaveLength(2);
    });

    it('counts the points of every lit area, for the perf overlay', () => {
        const tileMap = singleRowMap();
        const field = new LightField(tileMap);
        field.setLights([new Light(new Vector(0, 0), 900), new Light(new Vector(5, 5), 600)]);
        expect(field.pointCount).toBe(0);
        field.update(1);
        const expected = visibleFloats(tileMap, 0, 0, 900, null).length / 2 + visibleFloats(tileMap, 5, 5, 600, null).length / 2;
        expect(expected).toBeGreaterThan(0);
        expect(field.pointCount).toBe(expected);
    });

    it('draws each lit area for debugging: its rays, its outline and its points, coloured by whether it is sight', () => {
        const field = new LightField(singleRowMap());
        const eyes = new Light(new Vector(0, 0), 900).asSight();
        const other = new Light(new Vector(5, 5), 600);
        field.setLights([eyes, other]);
        field.update(1);
        const debug = new DebugShapeList();
        field.drawDebug(debug);

        const { colours, alphas } = strokeRuns(debug);
        expect(colours).toEqual([SIGHT_DEBUG_COLOUR, SIGHT_DEBUG_COLOUR, LIGHT_DEBUG_COLOUR, LIGHT_DEBUG_COLOUR]);
        expect(alphas).toEqual([RAY_ALPHA, OPAQUE, RAY_ALPHA, OPAQUE]);
        expect(countShapes(debug, DebugShapeKind.MARKER)).toBe(field.pointCount);
        expect(countShapes(debug, DebugShapeKind.LINE)).toBe(field.pointCount * 2);
        expect(countLinesFrom(debug, 5, 5)).toBe(other.litArea.polygon.pointCount);
    });

    it('draws a light only through the field, not as one of its entity\'s components, so it is drawn once', () => {
        const field = new LightField(singleRowMap());
        const light = new Light(new Vector(0, 0), 900);
        field.setLights([light]);
        field.update(1);
        const debug = new DebugShapeList();
        light.drawDebug(debug);
        expect(debug.count).toBe(0);
        light.drawArea(debug);
        expect(debug.count).toBe(field.pointCount * 3);
    });

    it('recomputes a cone of light when it is aimed somewhere else, passing its arc along', () => {
        const tileMap = singleRowMap();
        const field = new LightField(tileMap);
        const facing = new Point(10, 10, 0);
        const coneLight = new Light(new Vector(10, 10), 700).shining(new LightCone(facing, 0.4));
        field.setLights([coneLight]);
        field.update(1);
        expect(field.version).toBe(1);
        expect(coneLight.litArea.direction).toBe(0);
        expect(floatsOf(coneLight.litArea.polygon)).toEqual(visibleFloats(tileMap, 10, 10, 700, new LightArc(0, 0.4)));
        facing.direction = 0.005;
        field.update(1);
        expect(field.version).toBe(1);
        facing.direction = 1;
        field.update(1);
        expect(field.version).toBe(2);
        expect(coneLight.litArea.direction).toBe(1);
        expect(floatsOf(coneLight.litArea.polygon)).toEqual(visibleFloats(tileMap, 10, 10, 700, new LightArc(1, 0.4)));
    });

    it('lights all the way round when a light has no cone', () => {
        const tileMap = singleRowMap();
        const field = new LightField(tileMap);
        const light = new Light(new Vector(10, 10), 500);
        field.setLights([light]);
        field.update(1);
        expect(floatsOf(light.litArea.polygon)).toEqual(visibleFloats(tileMap, 10, 10, 500, null));
    });

    it('reveals what a sight light sees on the real masks, and nothing for any other light', () => {
        const chunks = chunksFromRows(['....']);
        const masks = new ChunkMasks(chunks);
        const field = new LightField(new TileMap(chunks), masks);
        field.setLights([new Light(new Vector(50, 50), 650)]);
        field.update(1);
        expect(masks.count).toBe(0);
        field.setLights([new Light(new Vector(10, 10), 900).asSight()]);
        field.update(1);
        expect(masks.count).toBe(1);
        expect(masks.maskAt(0, 0)!.version).toBe(1);
    });
});
