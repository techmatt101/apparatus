import { InputState } from '../input/InputState';

/** What a tap of one on-screen button does: a small class beside the feature that owns the button. */
export class TapTaker {
    tapped() : void {}
}

/**
 * The on-screen buttons (the game's own, numbered from 0: this game's `ScreenButton`) and the features that own
 * them: one feature to a button, taken from its constructor (`take`). A button tapped since the last step is done
 * at the start of the step, before anything else reads the input, in the buttons' order (`run`); a tap while the
 * game is stopped is dropped. Which buttons are on offer goes in the frame (this game's `HudState.buttons`), for
 * the page to show them: those taken, and the Skip button while a cutscene offers it (`offerSkip`).
 */
export class ScreenTaps {
    private readonly takers : Array<TapTaker | null> = new Array<TapTaker | null>();
    private readonly offered : boolean[] = new Array<boolean>();
    /** Which of the buttons is the Skip button. */
    private readonly skip : i32;

    /** For a game with `count` on-screen buttons, of which `skip` is the one that skips a cutscene. */
    constructor(count : i32, skip : i32) {
        this.skip = skip;
        for (let i = 0; i < count; i++) {
            this.takers.push(null);
            this.offered.push(false);
        }
    }

    /** This button is the feature's: `taker` does what a tap of it does. */
    take(button : i32, taker : TapTaker) : void {
        if (this.takers[button] !== null) throw new Error('Two features take one on-screen button: one to a button');
        this.takers[button] = taker;
        this.offered[button] = true;
    }

    /** Whether this button is on offer: a feature has it, or (Skip) a cutscene offers it now. */
    isOffered(button : i32) : boolean {
        return this.offered[button];
    }

    /** The Skip button up (a cutscene can be skipped now: a tap of it is read by the cutscene), or down again. */
    offerSkip(isOffered : boolean) : void {
        this.offered[this.skip] = isOffered;
    }

    /** Does what a tap of this button does, if it was tapped this step and is a feature's. */
    run(input : InputState, button : i32) : void {
        const taker = this.takers[button];
        if (taker !== null && input.isTapped(button)) taker.tapped();
    }
}
