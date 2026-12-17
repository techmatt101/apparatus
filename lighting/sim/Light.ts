import { Component } from '../../sim/core/components/Component';
import { ComponentDirectory } from '../../sim/core/components/ComponentDirectory';
import { Point } from '../../sim/geometry/Point';
import { Vector } from '../../sim/geometry/Vector';
import { DebugShapeList } from '../../contract/frame/DebugShapeList';
import { Polygon } from './Polygon';

/** How far into a cone's edge, in radians, its light fades out, unless said. */
export const DEFAULT_SOFT_EDGE : number = 0.15;
/** A lit area's `tileMapVersion` before it has been worked out. */
export const NEVER_COMPUTED : number = -1;

/** The debug view's colour for a sight light's area (cyan), and for any other light's (orange). */
export const SIGHT_DEBUG_COLOUR : number = 0x00ffff;
export const LIGHT_DEBUG_COLOUR : number = 0xffaa00;
const RAY_DEBUG_ALPHA : number = 0.2;
const POINT_DEBUG_SIZE : number = 4;

/** A light's colour: red, green and blue, 1 each for white. */
export class LightColour {
    r : number;
    g : number;
    b : number;

    constructor(r : number, g : number, b : number) {
        this.r = r;
        this.g = g;
        this.b = b;
    }
}

/** What makes a light a cone: what it's aimed by (`aim.direction`), how wide it is either side, and how soft its edge. */
export class LightCone {
    aim : Point;
    halfAngle : number;
    softEdge : number;

    constructor(aim : Point, halfAngle : number, softEdge : number = DEFAULT_SOFT_EDGE) {
        this.aim = aim;
        this.halfAngle = halfAngle;
        this.softEdge = softEdge;
    }
}

/**
 * What a light lit when it was last worked out (`LightField`): from where, aimed which way, how far and on which version of
 * the tile map, and the polygon it lit.
 */
export class LitArea {
    x : number = 0;
    y : number = 0;
    direction : number = 0;
    radius : number = 0;
    tileMapVersion : number = NEVER_COMPUTED;
    polygon : Polygon = new Polygon();
}

/**
 * A light on an entity: where it is, how far it reaches and how brightly, its colour and glow, whether it is a sight light
 * (what's in view, which reveals the map's masks and casts no body's shadows) or another, an optional cone, and how its
 * falloff is shaped. Goes in the game's slot for it (`LightSlots.light`). Its lit area is the `LightField`'s to work out.
 */
export class Light extends Component {
    pos : Vector;
    radius : number;
    intensity : number = 1;
    isSight : boolean = false;
    glow : number = 0;
    colour : LightColour = new LightColour(1, 1, 1);
    glowColour : LightColour = new LightColour(1, 1, 1);
    cone : LightCone | null = null;
    /** Its falloff picture's alpha is raised to this. */
    fade : number = 1;
    litArea : LitArea = new LitArea();

    constructor(pos : Vector, radius : number) {
        super();
        this.pos = pos;
        this.radius = radius;
    }

    /** Whether it gives any light now: on, and brighter than nothing. */
    get isLit() : boolean {
        return this.active && this.intensity > 0;
    }

    /** How bright it is. */
    brightness(intensity : number) : Light {
        this.intensity = intensity;
        return this;
    }

    /** Makes it a sight light. */
    asSight() : Light {
        this.isSight = true;
        return this;
    }

    /** Its colour, and its glow's. */
    coloured(colour : LightColour) : Light {
        this.colour = colour;
        this.glowColour = colour;
        return this;
    }

    /** How strongly it glows, and in what colour. */
    glowing(glow : number, colour : LightColour) : Light {
        this.glow = glow;
        this.glowColour = colour;
        return this;
    }

    /** Makes it a cone. */
    shining(cone : LightCone) : Light {
        this.cone = cone;
        return this;
    }

    /** How its falloff is shaped. */
    fading(fade : number) : Light {
        this.fade = fade;
        return this;
    }

    build(components : ComponentDirectory) : void {
        components.toGameSlot(this);
    }

    /**
     * Its lit area as it was last worked out: a faint ray from where it was worked out to each point, then its outline and a
     * marker at each point, cyan for a sight light and orange for any other. Drawn by `LightField.drawDebug` and
     * `LightingSystem.drawDebug`, not by the entity's own `drawDebug` (a Light draws nothing there), so a game that draws
     * both its entities and its lights draws each light once, after every entity.
     */
    drawArea(debug : DebugShapeList) : void {
        const area = this.litArea;
        const points = area.polygon.points, floats = area.polygon.floats;
        if (floats < 2) return;
        const colour = this.isSight ? SIGHT_DEBUG_COLOUR : LIGHT_DEBUG_COLOUR;
        debug.use(colour, RAY_DEBUG_ALPHA);
        for (let p = 0; p < floats; p += 2) {
            debug.line(area.x, area.y, points[p], points[p + 1]);
        }
        debug.use(colour);
        for (let p = 0; p < floats; p += 2) {
            const next = p + 2 === floats ? 0 : p + 2;
            debug.line(points[p], points[p + 1], points[next], points[next + 1]);
            debug.marker(points[p], points[p + 1], POINT_DEBUG_SIZE);
        }
    }
}
