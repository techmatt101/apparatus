import { describe, expect, it } from 'vitest';
import { LightFrameBuilder } from './LightFrameBuilder';
import { Flicker } from './Flicker';
import { Light, LightColour, LightCone } from './Light';
import { LightField } from './LightField';
import { LightingSystem } from './LightingSystem';
import { ShadowCaster } from './ShadowCaster';
import { openRoom } from './testing/lightFixtures';
import { slottedEntity, TestLightSlots } from './testing/lightSlots';
import { LIGHT_FLOATS, LightAt, NOT_A_CONE, VERTEX_FLOATS } from '../contract/lightLayout';
import type { LightFrameRecord } from '../contract/LightFrameRecord';
import { ChunkMasks } from '../../masks/sim/ChunkMasks';
import { chunksFromRows } from '../../mapgen/sim/testing/chunkFixtures';
import { Entity } from '../../sim/core/Entity';
import { Camera } from '../../sim/view/Camera';
import { Vector } from '../../sim/geometry/Vector';
import { TileMap } from '../../sim/world/TileMap';

const SCREEN_CENTRE = new Vector(600, 300);
const SIGHT_RADIUS = 1400;
const CONE_RADIUS = 700;
const CONE_HALF_ANGLE = 0.6;
const CONE_FADE = 1.8;
const GLOWING_RADIUS = 500;
const CASTER_RADIUS = 14;

/** A walled room of open floor, lit as a game lights it: entities, a lighting system over a light field, masks and a camera. */
class LitRoom {
    readonly chunks = chunksFromRows(openRoom(40));
    readonly masks = new ChunkMasks(this.chunks);
    readonly field = new LightField(new TileMap(this.chunks), this.masks);
    readonly camera = new Camera(SCREEN_CENTRE);
    readonly slots = new TestLightSlots();
    readonly system = new LightingSystem(this.field, this.slots, this.camera);
    readonly builder = new LightFrameBuilder(this.slots);
    readonly entities : Entity[] = [];
    readonly player : Entity;

    /** With the player's sight light at (x, y), and the camera on them. */
    constructor(x : number, y : number) {
        this.player = this.add(x, y);
        this.player.addComponent(new Light(this.player.pos, SIGHT_RADIUS).asSight());
        this.camera.setTarget(this.player.pos);
        this.camera.jumpToTarget();
    }

    add(x : number, y : number) : Entity {
        const entity = slottedEntity(x, y);
        this.entities.push(entity);
        return entity;
    }

    /** Every entity built and handed to the system, in the order they were added. */
    start() {
        for (const entity of this.entities) {
            entity.build();
            this.system.add(entity);
        }
    }

    /** One step: the entities (their flickers), the lights gathered, their areas worked out. */
    step(dt : number) {
        for (const entity of this.entities) entity.update(dt);
        this.system.update(dt);
        this.field.update(dt);
    }

    build() : LightFrameRecord {
        return this.builder.build(this.field, this.entities, this.masks, this.camera, this.player.pos);
    }
}

/** A light the player carries, shining ahead of them where they face. */
function addConeLight(room : LitRoom) : Entity {
    const holder = room.add(room.player.pos.x, room.player.pos.y);
    const aim = room.player.pos;
    const light = holder.addComponent(new Light(holder.pos, CONE_RADIUS)
        .shining(new LightCone(aim, CONE_HALF_ANGLE, CONE_HALF_ANGLE))
        .fading(CONE_FADE));
    holder.addComponent(new Flicker(light, 1, 3));
    return holder;
}

/** A flickering light that glows, standing at (x, y). */
function addGlowingLight(room : LitRoom, x : number, y : number) : Entity {
    const entity = room.add(x, y);
    const light = entity.addComponent(new Light(entity.pos, GLOWING_RADIUS).glowing(0.5, new LightColour(1, 0.8, 0.5)));
    entity.addComponent(new Flicker(light, 1.2, 5));
    return entity;
}

function addCaster(room : LitRoom, x : number, y : number) : Entity {
    const entity = room.add(x, y);
    entity.addComponent(new ShadowCaster(entity.pos, CASTER_RADIUS));
    return entity;
}

function lightNumber(frame : LightFrameRecord, light : number, at : LightAt) : number {
    return frame.f32[frame.lightOffset + light * LIGHT_FLOATS + at];
}

describe('LightFrameBuilder', () => {
    it('writes every shining light in the GPU light layout, cones as aim and edge cosines', () => {
        const room = new LitRoom(600, 300);
        room.player.pos.direction = 0;
        addConeLight(room);
        room.start();
        room.step(0.1);
        const frame = room.build();
        expect(frame.lightCount).toBeGreaterThanOrEqual(2);
        expect(lightNumber(frame, 0, LightAt.CENTRE_X)).toBe(600);
        expect(lightNumber(frame, 0, LightAt.RADIUS)).toBe(SIGHT_RADIUS);
        expect(lightNumber(frame, 0, LightAt.IS_SIGHT)).toBe(1);
        expect(lightNumber(frame, 0, LightAt.CONE_INNER)).toBe(NOT_A_CONE);
        let cone = -1;
        for (let i = 0; i < frame.lightCount; i++) {
            if (lightNumber(frame, i, LightAt.RADIUS) === CONE_RADIUS) cone = i;
        }
        expect(cone).toBeGreaterThan(0);
        expect(lightNumber(frame, cone, LightAt.CONE_X)).toBeCloseTo(1, 6);
        expect(lightNumber(frame, cone, LightAt.CONE_INNER)).toBeCloseTo(Math.fround(Math.cos(CONE_HALF_ANGLE)), 6);
        expect(lightNumber(frame, cone, LightAt.CONE_OUTER)).toBeCloseTo(1, 6);
        expect(lightNumber(frame, cone, LightAt.FADE)).toBeCloseTo(CONE_FADE, 6);
        expect(lightNumber(frame, cone, LightAt.IS_SIGHT)).toBe(0);
    });

    it('builds a fan for each lit area and rebuilds them only when something changed', () => {
        const room = new LitRoom(600, 300);
        room.start();
        room.step(0);
        let frame = room.build();
        expect(frame.u32[frame.fanCountOffset]).toBeGreaterThan(0);
        const version = frame.fanVersion;
        room.step(0);
        frame = room.build();
        expect(frame.fanVersion).toBe(version);
        room.player.pos.x += 50;
        room.step(0);
        frame = room.build();
        expect(frame.fanVersion).toBe(version + 1);
    });

    it('casts shadows from bodies for coloured lights but never for sight', () => {
        const room = new LitRoom(600, 300);
        addGlowingLight(room, 700, 300);
        addCaster(room, 800, 300);
        room.start();
        room.step(0.1);
        const frame = room.build();
        expect(frame.u32[frame.shadowCountOffset]).toBe(0);
        let shadowed = 0;
        for (let i = 1; i < frame.lightCount; i++) shadowed += frame.u32[frame.shadowCountOffset + i];
        expect(shadowed).toBeGreaterThan(0);
        expect(frame.shadowFloats).toBe(shadowed * VERTEX_FLOATS);
        expect(frame.shadowOffset).toBe(frame.fanOffset + frame.fanFloats);
        expect(frame.hasGlow).toBe(true);
    });

    it('lists remembered chunks in view once the player has seen them', () => {
        const room = new LitRoom(600, 300);
        room.start();
        room.step(0);
        const frame = room.build();
        expect(frame.memoryCount).toBeGreaterThan(0);
        expect(frame.memorySize).toBe(room.masks.size);
        const first = room.masks.maskAt(0, 0)!;
        expect(frame.memoryMasks[0]).toBe(first.pixels);
        expect(frame.u32[frame.memoryIdOffset]).toBe(first.id);
        expect(frame.u32[frame.memoryVersionOffset]).toBe(first.version);
        expect([frame.f32[frame.memoryOriginOffset], frame.f32[frame.memoryOriginOffset + 1]]).toEqual([first.left, first.top]);
    });

    it('lights nothing when the frame is unlit', () => {
        const room = new LitRoom(600, 300);
        room.start();
        room.step(0);
        room.build();
        const frame = room.builder.unlit(room.camera, room.player.pos);
        expect(frame.lightCount).toBe(0);
        expect(frame.memoryCount).toBe(0);
        expect(frame.hasGlow).toBe(false);
    });

    it('writes the view and the player, and keeps its arrays from frame to frame', () => {
        const room = new LitRoom(600, 300);
        addGlowingLight(room, 700, 300);
        addCaster(room, 800, 300);
        room.start();
        room.step(0.1);
        const frame = room.build();
        const f32 = frame.f32, u32 = frame.u32, masks = frame.memoryMasks;
        expect([frame.viewLeft, frame.viewTop, frame.zoom]).toEqual([room.camera.view.left, room.camera.view.top, room.camera.zoom]);
        expect([frame.focusX, frame.focusY]).toEqual([600, 300]);
        for (let i = 0; i < 5; i++) {
            room.step(0.1);
            room.build();
        }
        expect([frame.f32, frame.u32, frame.memoryMasks]).toEqual([f32, u32, masks]);
        expect(frame.f32).toBe(f32);
    });

    it('grows its floats when the fans and shadows outgrow them, keeping the fans it has', () => {
        const room = new LitRoom(600, 300);
        for (let i = 0; i < 40; i++) addGlowingLight(room, 200 + (i % 8) * 100, 200 + Math.floor(i / 8) * 60);
        for (let i = 0; i < 40; i++) addCaster(room, 150 + (i % 10) * 90, 150 + Math.floor(i / 10) * 90);
        room.start();
        room.step(0);
        const first = room.builder.frame.f32;
        const frame = room.build();
        expect(frame.f32).not.toBe(first);
        expect(frame.shadowOffset + frame.shadowFloats).toBeLessThanOrEqual(frame.f32.length);
        const fans = Array.from(frame.f32.subarray(frame.fanOffset, frame.fanOffset + frame.fanFloats));
        expect(fans.length).toBeGreaterThan(0);
        room.step(0);
        room.build();
        expect(Array.from(frame.f32.subarray(frame.fanOffset, frame.fanOffset + frame.fanFloats))).toEqual(fans);
    });
});
