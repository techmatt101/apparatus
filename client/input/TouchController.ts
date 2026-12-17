import type { IInputController } from './IInputController';
import type { InputTarget } from './InputTarget';
import { ScreenPoint } from './ScreenPoint';

export const STICK_RADIUS = 56;
export const STICK_DEAD_ZONE = 0.12;
const NO_TOUCH = -1;

export interface TouchStick {
    active : boolean;
    origin : ScreenPoint;
    knob : ScreenPoint;
}

export function stickVector(dx : number, dy : number, radius : number, deadZone : number, out : ScreenPoint) {
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(distance / radius, 1);
    if (distance === 0 || strength < deadZone) {
        out.set(0, 0);
        return out;
    }
    const scaled = (strength - deadZone) / (1 - deadZone);
    out.set(dx / distance * scaled, dy / distance * scaled);
    return out;
}

interface TouchPoint {
    identifier : number;
    clientX : number;
    clientY : number;
}

export class TouchController implements IInputController {
    readonly stick : TouchStick = { active: false, origin: new ScreenPoint(0, 0), knob: new ScreenPoint(0, 0) };
    /** How far the knob goes from where the thumb came down (css pixels): bigger with the rest of the UI on a big screen. */
    stickRadius = STICK_RADIUS;
    /**
     * Each touch coming down goes here first, at its place on the page (css pixels): true if it was
     * taken (a near miss of a button, say), so it starts no stick. Unset, or declining, and the stick
     * starts wherever the thumb comes down.
     */
    takesTouch : ((clientX : number, clientY : number) => boolean) | null = null;

    #element : HTMLElement;
    #signal : AbortSignal | undefined;
    #frame! : InputTarget;
    #stickTouch = NO_TOUCH;
    #movement = new ScreenPoint(0, 0);


    constructor(element : HTMLElement, signal? : AbortSignal) {
        this.#element = element;
        this.#signal = signal;
    }

    load(frame : InputTarget) {
        this.#frame = frame;
        const options = { passive: false, signal: this.#signal };
        this.#element.addEventListener('touchstart', (e) => this.#onStart(e), options);
        this.#element.addEventListener('touchmove', (e) => this.#onMove(e), options);
        this.#element.addEventListener('touchend', (e) => this.#onEnd(e), options);
        this.#element.addEventListener('touchcancel', (e) => this.#onEnd(e), options);
    }

    loadKeyBindings() {
    }

    update(dt : number) {
        if (this.stick.active) {
            stickVector(this.stick.knob.x - this.stick.origin.x, this.stick.knob.y - this.stick.origin.y, this.stickRadius, STICK_DEAD_ZONE, this.#movement);
            this.#frame.stickX += this.#movement.x;
            this.#frame.stickY += this.#movement.y;
        }
    }

    #onStart(e : TouchEvent) {
        e.preventDefault();
        const touches = e.changedTouches;
        for (let i = 0; i < touches.length; i++) {
            const touch = touches[i];
            if (this.takesTouch?.(touch.clientX, touch.clientY) === true) continue;
            if (this.#stickTouch !== NO_TOUCH) continue;
            const x = this.#localX(touch), y = this.#localY(touch);
            this.#stickTouch = touch.identifier;
            this.stick.active = true;
            this.stick.origin.set(x, y);
            this.stick.knob.set(x, y);
        }
    }

    #onMove(e : TouchEvent) {
        e.preventDefault();
        const touches = e.changedTouches;
        for (let i = 0; i < touches.length; i++) {
            if (touches[i].identifier === this.#stickTouch) {
                this.#moveKnob(this.#localX(touches[i]), this.#localY(touches[i]));
            }
        }
    }

    #onEnd(e : TouchEvent) {
        e.preventDefault();
        const touches = e.changedTouches;
        for (let i = 0; i < touches.length; i++) {
            if (touches[i].identifier === this.#stickTouch) {
                this.#stickTouch = NO_TOUCH;
                this.stick.active = false;
            }
        }
    }

    #moveKnob(x : number, y : number) {
        const stick = this.stick;
        const dx = x - stick.origin.x, dy = y - stick.origin.y;
        const distance = Math.hypot(dx, dy);
        const radius = this.stickRadius;
        const reach = distance > radius ? radius / distance : 1;
        stick.knob.set(stick.origin.x + dx * reach, stick.origin.y + dy * reach);
    }

    #localX(touch : TouchPoint) {
        return touch.clientX - this.#element.getBoundingClientRect().left;
    }

    #localY(touch : TouchPoint) {
        return touch.clientY - this.#element.getBoundingClientRect().top;
    }
}
