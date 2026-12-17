import { CollisionBehaviour } from './behaviours/CollisionBehaviour';

/**
 * What a collision does besides push, by kind: one behaviour per kind, each kind a number its module or game gives it
 * (a pickup's is PICKUP_BEHAVIOUR), none where it does none of that kind. Two bodies' behaviours of the same kind meet
 * when they touch (Collision.testBehaviours), kind by kind in order.
 */
export class CollisionBehaviourList {
    /** By kind: null where there is none of that kind. */
    readonly kinds : Array<CollisionBehaviour | null> = new Array<CollisionBehaviour | null>();

    /** This body's behaviour of `kind`. */
    set(kind : i32, behaviour : CollisionBehaviour) : void {
        while (this.kinds.length <= kind) this.kinds.push(null);
        this.kinds[kind] = behaviour;
    }

    /** Its behaviour of `kind`, or null. */
    get(kind : i32) : CollisionBehaviour | null {
        return kind < this.kinds.length ? this.kinds[kind] : null;
    }

    /** Whether it has a behaviour of any kind. */
    get hasAny() : bool {
        for (let i = 0; i < this.kinds.length; i++) if (this.kinds[i] !== null) return true;
        return false;
    }
}
