import { Component } from '../../sim/core/components/Component';
import { ComponentDirectory } from '../../sim/core/components/ComponentDirectory';
import { Signal } from '../../sim/util/Signal';

/** How much a thing can take before it dies: it dies once, as its value reaches 0, until it's given more with `set`. */
export class Health extends Component {
    value : number;
    isDead : boolean = false;
    /** It died (its value reached 0), once until `set` revives it. */
    readonly died : Signal<Health> = new Signal<Health>();

    constructor(value : number = 100) {
        super();
        this.value = value;
    }

    /** Its value now, alive again. */
    set(value : number) : void {
        this.value = value;
        this.isDead = false;
    }

    /** Takes `amount` off it, saying it died if that's the end of it. */
    take(amount : number) : void {
        this.value -= amount;
        if (this.value <= 0 && !this.isDead) {
            this.isDead = true;
            this.died.emit(this);
        }
    }

    /** Goes in the game's slot for it (CombatSlots). */
    build(components : ComponentDirectory) : void {
        components.toGameSlot(this);
    }
}
