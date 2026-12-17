import { AimSource } from './AimSource';

/**
 * One step's input as the engine's `InputState` takes it (`take`): the stick, the aim, each action held (by the game's
 * own numbering of its actions), a finger held on the action button, and each on-screen button tapped since the last
 * step (by the game's own numbering of its buttons). A game's step input implements it and carries whatever else the
 * game needs beside it. An interface, never a base class: the record crosses the WebAssembly module's edge, and asc's
 * bindings copy only a class with no base.
 */
export interface InputSource {
    /** The stick: -1 to 1 each way, y down. */
    readonly stickX : number;
    readonly stickY : number;
    /** Where the player is aiming, from them, in world units. */
    readonly aimX : number;
    readonly aimY : number;
    /** What is aiming (none until it first does). */
    readonly aimSource : AimSource;
    /** Each action held now, by the game's numbering of its actions. */
    readonly held : boolean[];
    /** A finger held on the action button (touch screens). */
    readonly actionButtonHeld : boolean;
    /** Each on-screen button tapped since the last step, by the game's numbering of its buttons. */
    readonly taps : boolean[];
}
