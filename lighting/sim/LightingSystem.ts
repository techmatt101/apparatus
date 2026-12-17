import { Entity } from '../../sim/core/Entity';
import { ISystem } from '../../sim/core/systems/ISystem';
import { SlotsOf } from '../../sim/core/components/GameSlots';
import { Camera } from '../../sim/view/Camera';
import { DebugShapeList } from '../../contract/frame/DebugShapeList';
import { Light } from './Light';
import { LightReceiver } from './LightField';
import { LightSlots } from './LightSlots';

/** The most lights lit in a step: those past it, in the order their entities were added, are left out. */
export const MOST_LIGHTS : i32 = 96;

/**
 * Gathers each step the lights that shine (their entity and the light on, brighter than nothing) and reach the camera's
 * view, now or where it's heading, at most `MOST_LIGHTS` in the order their entities were added, and hands them to its
 * receiver (a `LightField`). Finds each entity's light through the game's slots.
 */
export class LightingSystem implements ISystem<Entity> {
    private readonly lights : Light[] = [];
    private readonly owners : Entity[] = [];
    private readonly litLights : Light[] = [];
    private readonly receiver : LightReceiver;
    private readonly slots : SlotsOf<LightSlots>;
    private readonly view : Camera | null;

    /** With no view, every light that shines is lit, wherever it is. */
    constructor(receiver : LightReceiver, slots : SlotsOf<LightSlots>, view : Camera | null = null) {
        this.receiver = receiver;
        this.slots = slots;
        this.view = view;
    }

    /** Keeps the entity if it has a light (an entity with no game slots has none). */
    add(entity : Entity) : void {
        if (entity.components.game === null) return;
        const light = this.slots.of(entity.components).light;
        if (light !== null) {
            this.lights.push(light);
            this.owners.push(entity);
        }
    }

    update(dt : number) : void {
        const lights = this.lights, owners = this.owners, litLights = this.litLights;
        litLights.length = 0;
        for (let i = 0; i < lights.length && litLights.length < MOST_LIGHTS; i++) {
            const light = lights[i];
            if (owners[i].active && light.isLit && this.reachesView(light)) litLights.push(light);
        }
        this.receiver.setLights(litLights);
    }

    /** The lights lit in the last step, as `Light.drawDebug` draws them. */
    drawDebug(debug : DebugShapeList) : void {
        const litLights = this.litLights;
        for (let i = 0; i < litLights.length; i++) {
            litLights[i].drawDebug(debug);
        }
    }

    private reachesView(light : Light) : boolean {
        const view = this.view;
        return view === null || view.isInCurrentOrUpcomingView(light.pos, light.radius);
    }
}
