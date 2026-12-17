import { CollisionBehaviour } from '../../sim/core/behaviours/CollisionBehaviour';
import { Entity } from '../../sim/core/Entity';
import { Damage } from './Damage';
import { Health } from './Health';

/**
 * Hurting by touch, as a kind of collision behaviour (CollisionBehaviourList: the game gives each kind of hurt its own
 * number, so one thing's hurt can reach some bodies and not others). The one that inflicts its Damage is dominant, the
 * one whose Health takes it passive; when they touch, it hurts once its damage is ready, then waits its cooldown.
 */
export class DamageCollisionBehaviour extends CollisionBehaviour {
    private damage : Damage | null = null;
    private health : Health | null = null;

    /** Hurts what it touches by `damage`. */
    inflictDamage(damage : Damage) : DamageCollisionBehaviour {
        this.damage = damage;
        this.dominant = true;
        return this;
    }

    /** Takes what touches it out of `health`. */
    acceptDamage(health : Health) : DamageCollisionBehaviour {
        this.health = health;
        this.passive = true;
        return this;
    }

    action(opposing : CollisionBehaviour) : void {
        const damage = this.damage;
        if (damage !== null && damage.isReady) {
            (opposing as DamageCollisionBehaviour).takeDamage(damage.value);
            damage.dealt();
        }
    }

    /** Takes `amount` out of its health, if it has one. */
    takeDamage(amount : number) : void {
        const health = this.health;
        if (health !== null) health.take(amount);
    }

    /** Nothing: a hurt carries an amount, not who dealt it (see takeDamage). */
    reaction(data : Entity) : void {}
}
