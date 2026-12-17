import { Component } from '../../sim/core/components/Component';
import { ComponentDirectory } from '../../sim/core/components/ComponentDirectory';

/** How much a thing hurts what it hits, and how long it waits between one hurt and the next (in game time). */
export class Damage extends Component {
    value : number;
    cooldown : number;
    private cooldownRemaining : number = 0;

    constructor(value : number = 10, cooldown : number = 0) {
        super();
        this.value = value;
        this.cooldown = cooldown;
    }

    /** Whether it can hurt again yet. */
    get isReady() : boolean {
        return this.cooldownRemaining <= 0;
    }

    /** It hurt something: it waits its cooldown before it can again. */
    dealt() : void {
        this.cooldownRemaining = this.cooldown;
    }

    update(dt : number) : void {
        if (this.cooldownRemaining > 0) {
            this.cooldownRemaining -= dt;
        }
    }

    reset() : void {
        this.cooldownRemaining = 0;
    }

    /** Goes in the game's slot for it (CombatSlots). */
    build(components : ComponentDirectory) : void {
        components.toGameSlot(this);
    }
}
