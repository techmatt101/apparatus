import { Component } from '../../../sim/core/components/Component';
import type { ComponentDirectory } from '../../../sim/core/components/ComponentDirectory';
import { GameSlots, SlotsOf } from '../../../sim/core/components/GameSlots';
import { Entity } from '../../../sim/core/Entity';
import { Box } from '../../../sim/geometry/Box';
import { Point } from '../../../sim/geometry/Point';
import { Flicker } from '../Flicker';
import { Light } from '../Light';
import type { LightSlots } from '../LightSlots';
import { ShadowCaster } from '../ShadowCaster';

/** A game's slots, as a test's: the lighting's, and nothing else. */
export class TestSlots extends GameSlots implements LightSlots {
    light : Light | null = null;
    flicker : Flicker | null = null;
    shadowCaster : ShadowCaster | null = null;

    take(component : Component) {
        if (component instanceof Light) this.light = component;
        else if (component instanceof Flicker) this.flicker = component;
        else if (component instanceof ShadowCaster) this.shadowCaster = component;
        else throw new Error('TestSlots has no slot for this component');
    }
}

/** How a test's lighting finds its slots: the one downcast a game writes. */
export class TestLightSlots extends SlotsOf<LightSlots> {
    of(components : ComponentDirectory) : LightSlots {
        return components.game as TestSlots;
    }
}

/** An entity at (x, y) with the test's slots, nothing in them yet. */
export function slottedEntity(x = 0, y = 0) : Entity {
    const entity = new Entity('Test', new Point(x, y, 0), new Box(1, 1));
    entity.components.game = new TestSlots();
    return entity;
}
