import { describe, expect, it } from 'vitest';
import { AimSource } from '../../contract/input/AimSource';
import { CameraPose } from '../../contract/frame/CameraPose';
import { GamepadController } from './GamepadController';
import { TestAction, TestInputTarget } from './testing/testInput';

interface FakeGamepad {
    axes : number[];
    buttons : Array<{ pressed : boolean }>;
}

/** A 1200 by 600 view, and a gamepad the controller reads (or none). */
function setUp() {
    const pose = new CameraPose();
    pose.left = 0;
    pose.right = 1200;
    pose.top = 0;
    pose.bottom = 600;
    const pad : { gamepad : FakeGamepad | null } = { gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false }, { pressed: false }] } };
    const controller = new GamepadController(pose, 0.3, () => [pad.gamepad as unknown as Gamepad]);
    const frame = new TestInputTarget();
    controller.load(frame);
    controller.loadKeyBindings(new Map([['Button1', TestAction.ACTION_1]]));
    const step = () => {
        frame.stickX = frame.stickY = frame.aimX = frame.aimY = 0;
        controller.update(1);
    };
    return { controller, frame, pad, step };
}

describe('GamepadController', () => {
    it('ignores stick movement inside the dead zone', () => {
        const { frame, pad, step } = setUp();
        pad.gamepad!.axes = [0.2, 0.1, 0, 0];
        step();
        expect([frame.stickX, frame.stickY, frame.aimSource]).toEqual([0, 0, AimSource.NONE]);
        pad.gamepad!.axes = [0.8, 0, 0, -0.6];
        step();
        expect([frame.stickX, frame.stickY]).toEqual([0.8, 0]);
        expect(frame.aimY).toBeLessThan(0);
    });

    it('presses and releases mapped buttons only when they change', () => {
        const { frame, pad, step } = setUp();
        step();
        pad.gamepad!.buttons[1].pressed = true;
        step();
        expect(frame.isHeld(TestAction.ACTION_1)).toBe(true);
        pad.gamepad!.buttons[1].pressed = false;
        step();
        expect(frame.isHeld(TestAction.ACTION_1)).toBe(false);
    });

    it('does not fire buttons already held when the gamepad is first seen', () => {
        const { frame, pad, step } = setUp();
        pad.gamepad!.buttons[1].pressed = true;
        step();
        expect(frame.isHeld(TestAction.ACTION_1)).toBe(false);
    });

    it('does nothing without a connected gamepad', () => {
        const { pad, step } = setUp();
        pad.gamepad = null;
        expect(step).not.toThrow();
    });

    it('moves with the left stick and takes over aiming with the right stick', () => {
        const { frame, pad, step } = setUp();
        pad.gamepad!.axes = [1, 0, 0, 0];
        step();
        expect([frame.stickX, frame.stickY, frame.aimSource]).toEqual([1, 0, AimSource.NONE]);
        pad.gamepad!.axes = [0, 0, 0, 1];
        step();
        expect([frame.aimSource, frame.aimX, frame.aimY]).toEqual([AimSource.GAMEPAD, 0, 150]);
    });
});
