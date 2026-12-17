import { AimSource } from '../../contract/input/AimSource';
import { InputSource } from '../../contract/input/InputSource';
import { Vector } from '../geometry/Vector';

/** A list of `count` flags, all `value`. */
function flags(count : i32, value : boolean) : boolean[] {
    const out = new Array<boolean>();
    for (let i = 0; i < count; i++) out.push(value);
    return out;
}

/**
 * The player's input as the simulation reads it during a step: taken from the step's input (`take`, an
 * `InputSource`), or set straight by a test. Keys held, the stick, the aim, and the on-screen buttons
 * tapped this step (forgotten again with `endStep`). The actions and the buttons are the game's own,
 * numbered from 0: it says how many of each there are.
 */
export class InputState {
    movementCoordinates : Vector = new Vector(0, 0);
    directionCoordinates : Vector = new Vector(0, 0);
    aimSource : AimSource = AimSource.NONE;
    /** A finger held on the action button (touch screens). */
    actionButtonHeld : boolean = false;

    private pressed : boolean[];
    /** Keys held through a `reset`: not down again until they've been let go. */
    private ignored : boolean[];
    private tapped : boolean[];

    /** For a game with `actionCount` actions to hold and `buttonCount` on-screen buttons to tap. */
    constructor(actionCount : i32, buttonCount : i32) {
        this.pressed = flags(actionCount, false);
        this.ignored = flags(actionCount, false);
        this.tapped = flags(buttonCount, false);
    }

    isKeyDown(action : i32) : boolean {
        return this.pressed[action];
    }

    setKeyPress(action : i32) : void {
        this.pressed[action] = true;
    }

    setKeyRelease(action : i32) : void {
        this.pressed[action] = false;
        this.ignored[action] = false;
    }

    /** Whether this on-screen button was tapped this step. */
    isTapped(button : i32) : boolean {
        return this.tapped[button];
    }

    /** A tap of this on-screen button, for this step. */
    tap(button : i32) : void {
        this.tapped[button] = true;
    }

    /** Lets every key go: one still held from before (the key that closed a dialog) is down again only once it's been let go. */
    reset() : void {
        for (let i = 0; i < this.pressed.length; i++) {
            this.pressed[i] = false;
            this.ignored[i] = true;
        }
    }

    /** Takes the step's input: what's held, the stick, the aim and the taps. */
    take(frame : InputSource) : void {
        const held = frame.held;
        for (let i = 0; i < this.pressed.length; i++) {
            const isHeld = held[i];
            if (!isHeld) this.ignored[i] = false;
            this.pressed[i] = isHeld && !this.ignored[i];
        }
        this.movementCoordinates.set(frame.stickX, frame.stickY);
        this.directionCoordinates.set(frame.aimX, frame.aimY);
        this.aimSource = frame.aimSource;
        this.actionButtonHeld = frame.actionButtonHeld;
        const taps = frame.taps;
        for (let i = 0; i < this.tapped.length; i++) {
            if (taps[i]) this.tapped[i] = true;
        }
    }

    /** The step's over: its taps are forgotten. */
    endStep() : void {
        for (let i = 0; i < this.tapped.length; i++) this.tapped[i] = false;
    }
}
