import { Random } from '../../contract/math/random';
import { PICKUP_BEHAVIOUR, PickupCollisionBehavior } from './PickupCollisionBehavior';
import { CharacterAnimator } from '../../characters/sim/CharacterAnimator';
import { Collision, CollisionLayer } from '../../sim/core/components/Collision';
import { Material } from '../../sim/core/components/Material';
import { Entity } from '../../sim/core/Entity';
import { ZIndexLayer } from '../../sim/core/level/ZIndexLayer';
import { Box } from '../../sim/geometry/Box';
import { Circle } from '../../sim/geometry/Circle';
import { Point } from '../../sim/geometry/Point';
import { Listener } from '../../sim/util/Signal';

const PICKUP_BOX : number = 36;
const PICKUP_RADIUS : number = 20;
const PICKUP_SHADOW : number = 13;

/** The `type` of every pickup's entity. */
export const PICKUP_TYPE = 'Pickup';

/** Passes on that a pickup was collected, saying which. */
class Collected extends Listener<Entity> {
    private readonly pickup : Entity;
    private readonly onCollected : Listener<Entity>;

    constructor(pickup : Entity, onCollected : Listener<Entity>) {
        super();
        this.pickup = pickup;
        this.onCollected = onCollected;
    }

    hear(collector : Entity) : void {
        this.onCollected.hear(this.pickup);
    }
}

/**
 * Something lying on the floor for the player to walk over and collect: undrawn until it's dressed
 * (see dressPickup), and telling `onCollected` (which hears the pickup) when the player touches it. Not yet added to the level.
 */
export function spawnPickup(onCollected : Listener<Entity>, random : Random) : Entity {
    const pickup = new Entity(PICKUP_TYPE, new Point(0, 0, 0), new Box(PICKUP_BOX, PICKUP_BOX));

    const material = pickup.addComponent(new Material());
    material.shadowRadius = PICKUP_SHADOW;
    material.zIndex = ZIndexLayer.FOREGROUND;
    pickup.addComponent(new CharacterAnimator(pickup.pos, material, random));
    const collision = pickup.addComponent(Collision.circle(new Circle(PICKUP_RADIUS, pickup.pos), CollisionLayer.PICKUP, CollisionLayer.PLAYER));
    collision.isTrigger = true;
    const behaviour = new PickupCollisionBehavior().beCollected();
    behaviour.pickedUp.on(new Collected(pickup, onCollected));
    collision.behaviours.set(PICKUP_BEHAVIOUR, behaviour);

    pickup.build();
    return pickup;
}

/** Gives a pickup its picture (a sprite reference). */
export function dressPickup(pickup : Entity, sprite : number) : void {
    pickup.components.material!.setSprite(sprite);
}
