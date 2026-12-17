import type { InputTarget } from './InputTarget';
import type { KeyBindings } from './KeyMapper';
import { ScreenPoint } from './ScreenPoint';

const mouseButtonCode = (e : MouseEvent) => `Mouse${e.button}`;

export class MouseAndKeyboardController {
    pointerPos = new ScreenPoint(0, 0);

    #keys : KeyBindings = new Map();
    #frame! : InputTarget;
    #canvas : HTMLCanvasElement;
    #signal : AbortSignal | undefined;


    constructor(canvas : HTMLCanvasElement, signal? : AbortSignal) {
        this.#canvas = canvas;
        this.#signal = signal;
    }

    load(frame : InputTarget) {
        this.#frame = frame;
        this.#listenForButtons();
        this.#disableContextMenu();
        this.#trackPointer();
    }

    /** Which key holds which action (`resolveKeyMappings`, from the game's mappings and its table of actions). */
    loadKeyBindings(bindings : KeyBindings) {
        this.#keys = bindings;
    }

    #listenForButtons() {
        window.addEventListener('keyup', (e) => {
            this.#hold(this.#keys.get(e.code), false);
        }, { signal: this.#signal });

        window.addEventListener('keydown', (e) => {
            this.#hold(this.#keys.get(e.code), true);
        }, { signal: this.#signal });

        this.#canvas.addEventListener('mousedown', (e) => {
            this.pointerPos.x = e.offsetX;
            this.pointerPos.y = e.offsetY;
            this.#hold(this.#keys.get(mouseButtonCode(e)), true);
        }, { signal: this.#signal });

        window.addEventListener('mouseup', (e) => {
            this.#hold(this.#keys.get(mouseButtonCode(e)), false);
        }, { signal: this.#signal });
    }

    /** A mapped key down or up; one mapped to nothing is ignored. */
    #hold(action : number | undefined, isDown : boolean) {
        if (action !== undefined) this.#frame.hold(action, isDown);
    }

    #disableContextMenu() {
        this.#canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
        }, { signal: this.#signal });
    }

    #trackPointer() {
        this.#canvas.addEventListener('mousemove', (e) => {
            this.pointerPos.x = e.offsetX;
            this.pointerPos.y = e.offsetY;
        }, { signal: this.#signal });
    }
}
