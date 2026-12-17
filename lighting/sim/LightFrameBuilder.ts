import { ChunkData } from '../../contract/world/chunk';
import { IVector } from '../../contract/world/IVector';
import { Entity, isOn } from '../../sim/core/Entity';
import { SlotsOf } from '../../sim/core/components/GameSlots';
import { Camera } from '../../sim/view/Camera';
import { ChunkMask, ChunkMasks } from '../../masks/sim/ChunkMasks';
import { LightAt, LIGHT_FLOATS, MEMORY_FLOATS, MOST_LIGHTS, MOST_REMEMBERED, NOT_A_CONE, VERTEX_FLOATS } from '../contract/lightLayout';
import { LightFrameRecord } from '../contract/LightFrameRecord';
import { casterShadow, FLOATS_PER_CASTER_SHADOW } from './casterShadow';
import { fanFloatCount, fanTriangles } from './fanTriangles';
import { Light } from './Light';
import { LightField } from './LightField';
import { LightSlots } from './LightSlots';
import { ShadowCaster } from './ShadowCaster';

/** A polygon has at least three points: six numbers. */
const FEWEST_POLYGON_FLOATS : i32 = 6;
const NEVER_FANNED : i32 = -1;

/**
 * Writes a frame's lighting into its `frame` (a `LightFrameRecord`) for the client: every light its field lit (at most
 * `MOST_LIGHTS`), each one's fan (built again only when the field's version or its lights have changed, `fanVersion`
 * moving on), the shadows each caster on (`LightSlots.shadowCaster`) casts from every light but a sight light, the remembered
 * chunks in view and the view. Allocates nothing once its arrays have grown.
 */
export class LightFrameBuilder {
    /** What it writes: the same record every frame. */
    readonly frame : LightFrameRecord = new LightFrameRecord();
    private readonly slots : SlotsOf<LightSlots>;
    private readonly fannedLights : Light[] = [];
    private fannedFieldVersion : i32 = NEVER_FANNED;
    private readonly remembered : ChunkMask[] = [];

    /** `slots` finds an entity's shadow caster. */
    constructor(slots : SlotsOf<LightSlots>) {
        this.slots = slots;
    }

    /**
     * Writes the frame lit: `field`'s lights, their fans and their shadows from the casters among `entities` (in their order),
     * the remembered chunks of `masks` in the camera's view (none without masks), and the view (`camera`, and `focus`, the
     * player). Returns its frame.
     */
    build<D extends ChunkData>(field : LightField<D>, entities : Entity[], masks : ChunkMasks<D> | null, camera : Camera, focus : IVector) : LightFrameRecord {
        const lights = field.lights;
        this.writeLights(lights);
        this.writeFans(lights, field.version);
        this.writeShadows(lights, entities);
        if (masks !== null) this.writeRemembered<D>(masks, camera);
        else this.frame.memoryCount = 0;
        this.writeView(camera, focus);
        return this.frame;
    }

    /** Writes the frame unlit: no lights, no remembered chunks, and the view. Returns its frame. */
    unlit(camera : Camera, focus : IVector) : LightFrameRecord {
        const frame = this.frame;
        frame.lightCount = 0;
        frame.hasGlow = false;
        frame.memoryCount = 0;
        this.writeView(camera, focus);
        return frame;
    }

    private writeView(camera : Camera, focus : IVector) : void {
        const frame = this.frame;
        frame.viewLeft = camera.view.left;
        frame.viewTop = camera.view.top;
        frame.zoom = camera.zoom;
        frame.focusX = focus.x;
        frame.focusY = focus.y;
    }

    private writeLights(lights : Light[]) : void {
        const frame = this.frame;
        frame.lightCount = i32(Math.min(lights.length, MOST_LIGHTS));
        frame.hasGlow = false;
        const data = frame.f32;
        for (let i = 0; i < frame.lightCount; i++) {
            const light = lights[i];
            const offset = frame.lightOffset + i * LIGHT_FLOATS;
            data[offset + LightAt.CENTRE_X] = light.pos.x as f32;
            data[offset + LightAt.CENTRE_Y] = light.pos.y as f32;
            data[offset + LightAt.RADIUS] = light.radius as f32;
            data[offset + LightAt.INTENSITY] = light.intensity as f32;
            data[offset + LightAt.RED] = light.colour.r as f32;
            data[offset + LightAt.GREEN] = light.colour.g as f32;
            data[offset + LightAt.BLUE] = light.colour.b as f32;
            data[offset + LightAt.GLOW] = light.glow as f32;
            data[offset + LightAt.GLOW_RED] = light.glowColour.r as f32;
            data[offset + LightAt.GLOW_GREEN] = light.glowColour.g as f32;
            data[offset + LightAt.GLOW_BLUE] = light.glowColour.b as f32;
            data[offset + LightAt.IS_SIGHT] = light.isSight ? 1 : 0;
            this.writeCone(data, light, offset);
            data[offset + LightAt.FADE] = light.fade as f32;
            if (light.glow > 0) frame.hasGlow = true;
        }
    }

    /** The cone's aim and the cosines its edge fades between; a light with none points along x and has `NOT_A_CONE`. */
    private writeCone(data : Float32Array, light : Light, offset : i32) : void {
        const cone = light.cone;
        if (cone === null) {
            data[offset + LightAt.CONE_X] = 1;
            data[offset + LightAt.CONE_Y] = 0;
            data[offset + LightAt.CONE_INNER] = NOT_A_CONE as f32;
            data[offset + LightAt.CONE_OUTER] = NOT_A_CONE as f32;
            return;
        }
        const aim = cone.aim.direction;
        data[offset + LightAt.CONE_X] = Math.cos(aim) as f32;
        data[offset + LightAt.CONE_Y] = Math.sin(aim) as f32;
        data[offset + LightAt.CONE_INNER] = Math.cos(cone.halfAngle) as f32;
        data[offset + LightAt.CONE_OUTER] = Math.cos(Math.max(cone.halfAngle - cone.softEdge, 0)) as f32;
    }

    /** Whether the fans written last are of these very lights, at this version of the field. */
    private fansAreCurrent(lights : Light[], fieldVersion : i32) : boolean {
        const previous = this.fannedLights;
        if (fieldVersion !== this.fannedFieldVersion || this.frame.lightCount !== previous.length) return false;
        for (let i = 0; i < previous.length; i++) {
            if (lights[i] !== previous[i]) return false;
        }
        return true;
    }

    private writeFans(lights : Light[], fieldVersion : i32) : void {
        if (this.fansAreCurrent(lights, fieldVersion)) return;
        const frame = this.frame;
        let floats : i32 = 0;
        for (let i = 0; i < frame.lightCount; i++) {
            const polygonFloats = lights[i].litArea.polygon.floats;
            if (polygonFloats >= FEWEST_POLYGON_FLOATS) floats += fanFloatCount(polygonFloats);
        }
        frame.reserve(frame.fanOffset + floats);
        const data = frame.f32, u32 = frame.u32;
        const fannedLights = this.fannedLights;
        fannedLights.length = 0;
        let offset : i32 = 0;
        for (let i = 0; i < frame.lightCount; i++) {
            const light = lights[i];
            const area = light.litArea;
            const firstVertex = i32(offset / VERTEX_FLOATS);
            if (area.polygon.floats >= FEWEST_POLYGON_FLOATS) {
                offset = fanTriangles(area.x, area.y, area.polygon.points, area.polygon.floats, data, frame.fanOffset + offset) - frame.fanOffset;
            }
            u32[frame.fanFirstOffset + i] = firstVertex;
            u32[frame.fanCountOffset + i] = i32(offset / VERTEX_FLOATS) - firstVertex;
            fannedLights.push(light);
        }
        frame.fanFloats = offset;
        this.fannedFieldVersion = fieldVersion;
        frame.fanVersion++;
    }

    /** The entity's shadow caster if it's on, or null. */
    private casterOf(entity : Entity) : ShadowCaster | null {
        if (entity.components.game === null) return null;
        const caster = this.slots.of(entity.components).shadowCaster;
        return isOn(entity, caster) ? caster : null;
    }

    private writeShadows(lights : Light[], entities : Entity[]) : void {
        const frame = this.frame;
        let casterCount : i32 = 0;
        for (let i = 0; i < entities.length; i++) {
            if (this.casterOf(entities[i]) !== null) casterCount++;
        }
        frame.shadowOffset = frame.fanOffset + frame.fanFloats;
        frame.reserve(frame.shadowOffset + frame.lightCount * casterCount * FLOATS_PER_CASTER_SHADOW);
        const data = frame.f32, u32 = frame.u32;
        const start = frame.shadowOffset;
        let offset : i32 = 0;
        for (let i = 0; i < frame.lightCount; i++) {
            const light = lights[i];
            const firstVertex = i32(offset / VERTEX_FLOATS);
            if (!light.isSight) {
                for (let j = 0; j < entities.length; j++) {
                    const caster = this.casterOf(entities[j]);
                    if (caster === null) continue;
                    offset = casterShadow(light.pos.x, light.pos.y, light.radius, caster.pos.x, caster.pos.y, caster.radius, data, start + offset) - start;
                }
            }
            u32[frame.shadowFirstOffset + i] = firstVertex;
            u32[frame.shadowCountOffset + i] = i32(offset / VERTEX_FLOATS) - firstVertex;
        }
        frame.shadowFloats = offset;
    }

    private writeRemembered<D extends ChunkData>(masks : ChunkMasks<D>, camera : Camera) : void {
        const frame = this.frame;
        const remembered = masks.inView(camera, this.remembered);
        frame.memoryCount = i32(Math.min(remembered.length, MOST_REMEMBERED));
        frame.memorySize = masks.size;
        const data = frame.f32, u32 = frame.u32, memoryMasks = frame.memoryMasks;
        memoryMasks.length = 0;
        for (let i = 0; i < frame.memoryCount; i++) {
            const mask = remembered[i];
            data[frame.memoryOriginOffset + i * MEMORY_FLOATS] = mask.left as f32;
            data[frame.memoryOriginOffset + i * MEMORY_FLOATS + 1] = mask.top as f32;
            u32[frame.memoryIdOffset + i] = mask.id;
            u32[frame.memoryVersionOffset + i] = mask.version;
            memoryMasks.push(mask.pixels);
        }
    }
}
