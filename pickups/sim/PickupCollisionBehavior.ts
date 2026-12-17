import { CollisionBehaviour } from '../../sim/core/behaviours/CollisionBehaviour';
import { Entity } from '../../sim/core/Entity';
import { Signal } from '../../sim/util/Signal';

/** The pickup's kind of collision behaviour (see CollisionBehaviourList). */
export const PICKUP_BEHAVIOUR : i32 = 0;

/** Who collects (dominant) or is collected (passive) when two bodies touch. */
export class PickupCollisionBehavior extends CollisionBehaviour {
    /** It was collected, by whom. */
    readonly pickedUp : Signal<Entity> = new Signal<Entity>();

    private collector : Entity | null = null;

    collectAs(collector : Entity) : PickupCollisionBehavior {
        this.collector = collector;
        this.dominant = true;
        return this;
    }

    /** Lets itself be collected: `pickedUp` says when. */
    beCollected() : PickupCollisionBehavior {
        this.passive = true;
        return this;
    }

    action(opposingBehavior : CollisionBehaviour) : void {
        const collector = this.collector;
        if (collector !== null) {
            opposingBehavior.reaction(collector);
        }
    }

    reaction(collector : Entity) : void {
        this.pickedUp.emit(collector);
    }
}
