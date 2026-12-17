import type { AimSource } from '../../contract/input/AimSource';

/**
 * What the devices fill in between steps: a game's own record of what the player did (this game's `InputFrame`), seen
 * as the stick, the aim, and its keys held by number in the game's table of actions (see `resolveKeyMappings`).
 */
export interface InputTarget {
    /** The stick: -1 to 1 each way, y down. */
    stickX : number;
    stickY : number;
    /** Where the player is aiming, from their character, in world units, and what's aiming. */
    aimX : number;
    aimY : number;
    aimSource : AimSource;
    isHeld(action : number) : boolean;
    /** Holds a key down (`isDown`), or lets it go. */
    hold(action : number, isDown : boolean) : void;
    /** Lets every key go (the window lost focus). */
    releaseAll() : void;
}

/** The four actions in a game's table that the keyboard's stick is read from. */
export interface StickActions {
    readonly up : number;
    readonly down : number;
    readonly left : number;
    readonly right : number;
}
