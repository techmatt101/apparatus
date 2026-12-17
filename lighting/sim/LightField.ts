import { ChunkData } from '../../contract/world/chunk';
import { DebugShapeList } from '../../contract/frame/DebugShapeList';
import { TileMap } from '../../sim/world/TileMap';
import { ChunkMasks } from '../../masks/sim/ChunkMasks';
import { Light, LitArea } from './Light';
import { LightArc, VisibilityPolygons } from './visibility';
import { Polygon } from './Polygon';

/** How far a light moves, in world pixels, before what it lights is worked out again. */
const LEAST_LIGHT_MOVEMENT : number = 0.5;
/** How far a cone turns, in radians, before what it lights is worked out again. */
const LEAST_AIM_TURN : number = 0.01;

/** What is handed the lights to light each step (`LightingSystem`): a `LightField`, or a stand-in in a test. */
export abstract class LightReceiver {
    /** The lights lit this step, in order; the list is the giver's, read until it gives the next. */
    abstract setLights(lights : Light[]) : void;
}

/**
 * Works out what each light it is given lights (`Light.litArea`, a visibility polygon), only when the light has moved or
 * turned enough, its radius changed, or the tile map's version moved on; `version` moves on with each one worked out, so
 * the fans drawn from them are built again only then. What a sight light lights is revealed on the map's masks, if it has
 * them.
 */
export class LightField<D extends ChunkData = ChunkData> extends LightReceiver {
    /** The lights lit this step (`setLights`). */
    lights : Light[] = [];
    /** Moves on each time a light's area is worked out. */
    version : i32 = 0;
    private readonly tileMap : TileMap<D>;
    private readonly masks : ChunkMasks<D> | null;
    private readonly arc : LightArc = new LightArc();
    private readonly visible : Polygon = new Polygon();
    private readonly visibility : VisibilityPolygons = new VisibilityPolygons();

    constructor(tileMap : TileMap<D>, masks : ChunkMasks<D> | null = null) {
        super();
        this.tileMap = tileMap;
        this.masks = masks;
    }

    setLights(lights : Light[]) : void {
        this.lights = lights;
    }

    /** Works out again the area of each light that needs it. */
    update(dt : number) : void {
        const lights = this.lights;
        for (let i = 0; i < lights.length; i++) {
            this.refreshLitArea(lights[i]);
        }
    }

    /** How many points every light's area has, together: a measure of the lighting's cost. */
    get pointCount() : i32 {
        let points : i32 = 0;
        const lights = this.lights;
        for (let i = 0; i < lights.length; i++) {
            points += lights[i].litArea.polygon.pointCount;
        }
        return points;
    }

    /** Each of its lights' areas, as `Light.drawDebug` draws them. */
    drawDebug(debug : DebugShapeList) : void {
        const lights = this.lights;
        for (let i = 0; i < lights.length; i++) {
            lights[i].drawDebug(debug);
        }
    }

    private arcOf(light : Light, direction : number) : LightArc | null {
        const cone = light.cone;
        if (cone === null) return null;
        this.arc.direction = direction;
        this.arc.halfAngle = cone.halfAngle;
        return this.arc;
    }

    private refreshLitArea(light : Light) : void {
        const x = light.pos.x, y = light.pos.y;
        const cone = light.cone;
        const direction = cone !== null ? cone.aim.direction : 0;
        const area : LitArea = light.litArea;
        const tileMapVersion = this.tileMap.version;
        const isCurrent = area.tileMapVersion === tileMapVersion
            && area.radius === light.radius
            && Math.hypot(x - area.x, y - area.y) <= LEAST_LIGHT_MOVEMENT
            && Math.abs(direction - area.direction) <= LEAST_AIM_TURN;
        if (isCurrent) return;
        this.visibility.compute<D>(this.tileMap, x, y, light.radius, this.arcOf(light, direction), this.visible);
        area.polygon.copy(this.visible);
        area.x = x;
        area.y = y;
        area.direction = direction;
        area.radius = light.radius;
        area.tileMapVersion = tileMapVersion;
        this.version++;
        const masks = this.masks;
        if (light.isSight && masks !== null) masks.reveal(area.polygon.points, area.polygon.floats);
    }
}
