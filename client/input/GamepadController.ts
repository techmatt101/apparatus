import type { CameraPose } from '../../contract/frame/CameraPose';
import { AimSource } from '../../contract/input/AimSource';
import type { IInputController } from './IInputController';
import type { InputTarget } from './InputTarget';
import type { KeyBindings } from './KeyMapper';

/** Which of a standard gamepad's axes is which. */
export enum GamepadAxis {
    LEFT_HORIZONTAL = 0,
    LEFT_VERTICAL = 1,
    RIGHT_HORIZONTAL = 2,
    RIGHT_VERTICAL = 3,
}

/** How far a stick must lean (0 to 1) before it counts, unless a game says otherwise. */
export const GAMEPAD_DEAD_ZONE = 0.3;
/** How many buttons a gamepad's binding names are made for up front (`Button0`...): one past that is named as it's first seen. */
const NAMED_BUTTONS = 20;
const BUTTON_NAME = 'Button';

/** Where a gamepad comes from: the browser's `navigator.getGamepads`, unless a test hands one. */
export type GamepadSource = () => ArrayLike<Gamepad | null>;

const browserGamepads : GamepadSource = () => navigator.getGamepads();

/**
 * The first gamepad: its left stick moves (added to the frame's stick), its right stick aims (the frame's aim, a reach
 * of a quarter of the view's shorter side round the player, as `AimSource.GAMEPAD`), and its buttons hold the actions
 * their bindings name (`Button0`, `Button1`...), each as it goes down or up and never one held when the pad is first
 * seen. A stick leaning less than the dead zone is still.
 */
export class GamepadController implements IInputController {
    #frame! : InputTarget;
    #bindings : KeyBindings = new Map();
    readonly #pose : CameraPose;
    readonly #deadZone : number;
    readonly #gamepads : GamepadSource;
    #lastPressed : boolean[] = [];
    #buttonNames : string[] = [];

    /** Aims through `pose`, the frame's camera as the last frame had it. */
    constructor(pose : CameraPose, deadZone = GAMEPAD_DEAD_ZONE, gamepads : GamepadSource = browserGamepads) {
        this.#pose = pose;
        this.#deadZone = deadZone;
        this.#gamepads = gamepads;
        for (let i = 0; i < NAMED_BUTTONS; i++) this.#buttonNames.push(`${BUTTON_NAME}${i}`);
    }

    load(frame : InputTarget) {
        this.#frame = frame;
    }

    loadKeyBindings(bindings : KeyBindings) {
        this.#bindings = bindings;
    }

    update(_dt : number) {
        const gamepad = this.#gamepads()[0];
        if (gamepad === undefined || gamepad === null) return;
        this.#updateSticks(gamepad);
        this.#updateButtons(gamepad);
    }

    #updateSticks(gamepad : Gamepad) {
        const frame = this.#frame, axes = gamepad.axes, deadZone = this.#deadZone;
        const leftX = axes[GamepadAxis.LEFT_HORIZONTAL] ?? 0, leftY = axes[GamepadAxis.LEFT_VERTICAL] ?? 0;
        if (Math.hypot(leftX, leftY) > deadZone) {
            frame.stickX += leftX;
            frame.stickY += leftY;
        }
        const rightX = axes[GamepadAxis.RIGHT_HORIZONTAL] ?? 0, rightY = axes[GamepadAxis.RIGHT_VERTICAL] ?? 0;
        if (Math.hypot(rightX, rightY) > deadZone) {
            const pose = this.#pose;
            const reach = Math.min(pose.right - pose.left, pose.bottom - pose.top) / 4;
            frame.aimSource = AimSource.GAMEPAD;
            frame.aimX = rightX * reach;
            frame.aimY = rightY * reach;
        }
    }

    #updateButtons(gamepad : Gamepad) {
        const buttons = gamepad.buttons, lastPressed = this.#lastPressed;
        const isFirstPoll = lastPressed.length === 0;
        for (let i = 0; i < buttons.length; i++) {
            const pressed = buttons[i].pressed;
            const changed = !isFirstPoll && pressed !== lastPressed[i];
            lastPressed[i] = pressed;
            if (!changed) continue;
            const action = this.#bindings.get(this.#buttonName(i));
            if (action !== undefined) this.#frame.hold(action, pressed);
        }
    }

    #buttonName(i : number) : string {
        const names = this.#buttonNames;
        while (names.length <= i) names.push(`${BUTTON_NAME}${names.length}`);
        return names[i];
    }
}
