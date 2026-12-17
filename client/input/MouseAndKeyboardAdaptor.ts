import type { CameraPose } from '../../contract/frame/CameraPose';
import type { IInputController } from './IInputController';
import { AimSource } from '../../contract/input/AimSource';
import type { InputTarget } from './InputTarget';
import type { KeyBindings } from './KeyMapper';
import type { StickActions } from './InputTarget';
import type { MouseAndKeyboardController } from './MouseAndKeyboardController';
import { ScreenPoint } from './ScreenPoint';

/**
 * The keyboard's arrow keys as the stick, and the mouse as the aim: aimed through the camera as the
 * last frame had it (`pose`, the frame's own, filled afresh as each frame is built).
 */
export class MouseAndKeyboardAdaptor implements IInputController {
    #mouseAndKeyboardController : MouseAndKeyboardController;
    #lastPos = new ScreenPoint(0, 0);
    #pose : CameraPose;
    #frame! : InputTarget;
    /** The actions the stick is read from (the game's arrow keys). */
    readonly #stick : StickActions;


    constructor(mouseAndKeyboardController : MouseAndKeyboardController, pose : CameraPose, stick : StickActions) {
        this.#mouseAndKeyboardController = mouseAndKeyboardController;
        this.#pose = pose;
        this.#stick = stick;
    }

    load(frame : InputTarget) {
        this.#frame = frame;
        this.#mouseAndKeyboardController.load(frame);
    }

    loadKeyBindings(bindings : KeyBindings) {
        this.#mouseAndKeyboardController.loadKeyBindings(bindings);
    }

    update(_dt : number) {
        const frame = this.#frame;
        const stick = this.#stick;
        if (frame.isHeld(stick.left)) frame.stickX -= 1;
        if (frame.isHeld(stick.right)) frame.stickX += 1;
        if (frame.isHeld(stick.up)) frame.stickY -= 1;
        if (frame.isHeld(stick.down)) frame.stickY += 1;

        const mouseMoved = !this.#lastPos.equals(this.#mouseAndKeyboardController.pointerPos);
        if (mouseMoved) {
            frame.aimSource = AimSource.MOUSE;
        }
        if (frame.aimSource === AimSource.MOUSE) {
            this.#aimAtPointer();
        }
    }

    #aimAtPointer() {
        const pose = this.#pose;
        const pointer = this.#mouseAndKeyboardController.pointerPos;
        const aimX = pose.left + pointer.x / pose.zoom;
        const aimY = pose.top + pointer.y / pose.zoom;
        const clampedX = Math.min(Math.max(aimX, pose.left), pose.right);
        const clampedY = Math.min(Math.max(aimY, pose.top), pose.bottom);
        pointer.x += (clampedX - aimX) * pose.zoom;
        pointer.y += (clampedY - aimY) * pose.zoom;

        const targetX = pose.hasTarget ? pose.targetX : pose.x;
        const targetY = pose.hasTarget ? pose.targetY : pose.y;
        this.#frame.aimX = clampedX - targetX;
        this.#frame.aimY = clampedY - targetY;
        this.#lastPos.copy(pointer);
    }
}
