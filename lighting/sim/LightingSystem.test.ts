import { describe, expect, it } from 'vitest';
import { LightingSystem } from './LightingSystem';
import { Light } from './Light';
import { LightReceiver } from './LightField';
import { slottedEntity, TestLightSlots } from './testing/lightSlots';
import { Camera } from '../../sim/view/Camera';
import { Vector } from '../../sim/geometry/Vector';
import type { Entity } from '../../sim/core/Entity';
import { DebugShapeList } from '../../contract/frame/DebugShapeList';

const VIEW_HALF_WIDTH = 600;
const VIEW_HALF_HEIGHT = 300;

/** Keeps a copy of the lights it was last handed. */
class RecordingReceiver extends LightReceiver {
    received : Light[] = [];

    setLights(lights : Light[]) {
        this.received = lights.slice();
    }
}

function lit(intensity : number) : { entity : Entity; light : Light } {
    const entity = slottedEntity();
    const light = entity.addComponent(new Light(entity.pos, 100).brightness(intensity));
    entity.build();
    return { entity, light };
}

describe('LightingSystem', () => {
    it('hands the lighting only the lights that are currently shining', () => {
        const receiver = new RecordingReceiver();
        const system = new LightingSystem(receiver, new TestLightSlots());
        const on = lit(1), off = lit(0), inactive = lit(1);
        inactive.entity.active = false;
        system.add(on.entity);
        system.add(off.entity);
        system.add(inactive.entity);
        system.add(slottedEntity());
        system.update(1);
        expect(receiver.received).toEqual([on.light]);

        off.light.intensity = 0.5;
        system.update(1);
        expect(receiver.received).toHaveLength(2);
        expect(receiver.received[0]).toBe(on.light);
        expect(receiver.received[1]).toBe(off.light);
    });

    it('leaves out lights that cannot reach the camera view', () => {
        const receiver = new RecordingReceiver();
        const nearby = lit(1), faraway = lit(1);
        faraway.entity.pos.set(5000, 0);
        const view = new Camera(new Vector(VIEW_HALF_WIDTH, VIEW_HALF_HEIGHT));
        view.pos.set(0, 0);
        const system = new LightingSystem(receiver, new TestLightSlots(), view);
        system.add(nearby.entity);
        system.add(faraway.entity);
        system.update(1);
        expect(receiver.received).toHaveLength(1);
        expect(receiver.received[0]).toBe(nearby.light);
    });

    it('passes over an entity with no game slots, and draws the lights it lit for debugging', () => {
        const receiver = new RecordingReceiver();
        const system = new LightingSystem(receiver, new TestLightSlots());
        const { entity, light } = lit(1);
        light.litArea.polygon.add(0, 0);
        light.litArea.polygon.add(10, 0);
        light.litArea.polygon.add(0, 10);
        system.add(entity);
        const bare = slottedEntity();
        bare.components.game = null;
        system.add(bare);
        system.update(1);
        const debug = new DebugShapeList();
        system.drawDebug(debug);
        // Three rays, three edges and three markers.
        expect(debug.count).toBe(9);
    });
});
