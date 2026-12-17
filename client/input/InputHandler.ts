import type { IInputController } from './IInputController';
import type { InputTarget } from './InputTarget';

/**
 * The devices, and the game's record they fill in between steps (`frame`, this game's `InputFrame`): handed to the
 * simulation at the start of each step, and what happened once cleared by the game once it's had it.
 */
export class InputHandler<F extends InputTarget> {
    #controllers : IInputController[] = [];
    readonly #frame : F;


    constructor(frame : F, signal? : AbortSignal) {
        this.#frame = frame;
        window.addEventListener('blur', () => {
            this.#frame.releaseAll();
        }, { signal });
    }

    /** What the player is doing, as of the last `update`. */
    get frame() : F {
        return this.#frame;
    }

    loadController(controller : IInputController) {
        this.#controllers.push(controller);
    }

    load() {
        const controllers = this.#controllers;
        for (let i = 0; i < controllers.length; i++) {
            controllers[i].load(this.#frame);
        }
    }

    /** The stick and aim afresh from every device, for the step about to be taken. */
    update(dt : number) {
        const frame = this.#frame;
        frame.stickX = 0;
        frame.stickY = 0;
        frame.aimX = 0;
        frame.aimY = 0;

        const controllers = this.#controllers;
        for (let i = 0; i < controllers.length; i++) {
            controllers[i].update(dt);
        }
    }
}
