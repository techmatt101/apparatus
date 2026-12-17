import { describe, expect, it } from 'vitest';
import { AimSource } from '../../contract/input/AimSource';
import { CameraPose } from '../../contract/frame/CameraPose';
import { MouseAndKeyboardAdaptor } from './MouseAndKeyboardAdaptor';
import type { MouseAndKeyboardController } from './MouseAndKeyboardController';
import { ScreenPoint } from './ScreenPoint';
import { TestAction, TestInputTarget } from './testing/testInput';

/** A 1200 by 600 screen's camera, following her to (1000, 1000), as the last frame had it. */
function poseAt(zoom : number) {
    const pose = new CameraPose();
    pose.x = pose.targetX = 1000;
    pose.y = pose.targetY = 1000;
    pose.hasTarget = true;
    pose.zoom = zoom;
    pose.left = 1000 - 600 / zoom;
    pose.right = 1000 + 600 / zoom;
    pose.top = 1000 - 300 / zoom;
    pose.bottom = 1000 + 300 / zoom;
    return pose;
}

function setUp(zoom = 1) {
    const controller = { pointerPos: new ScreenPoint(0, 0), load() {}, loadKeyBindings() {} };
    const adaptor = new MouseAndKeyboardAdaptor(controller as unknown as MouseAndKeyboardController, poseAt(zoom), { up: TestAction.UP, down: TestAction.DOWN, left: TestAction.LEFT, right: TestAction.RIGHT });
    const state = new TestInputTarget();
    adaptor.load(state);
    return { adaptor, state, pointer: controller.pointerPos };
}

const aimOf = (state : TestInputTarget) => ({ x: state.aimX, y: state.aimY });

describe('MouseAndKeyboardAdaptor', () => {
    it('turns held direction keys into movement', () => {
        const { adaptor, state } = setUp();
        state.hold(TestAction.RIGHT, true);
        state.hold(TestAction.UP, true);
        adaptor.update(1);
        expect([state.stickX, state.stickY]).toEqual([1, -1]);
    });

    it('does not aim until the mouse has moved', () => {
        const { adaptor, state } = setUp();
        adaptor.update(1);
        expect(state.aimSource).toBe(AimSource.NONE);
        expect(aimOf(state)).toMatchObject({ x: 0, y: 0 });
    });

    it('aims from the player to the world point under the mouse, and keeps aiming while still', () => {
        const { adaptor, state, pointer } = setUp();
        pointer.set(900, 200);
        adaptor.update(1);
        expect(state.aimSource).toBe(AimSource.MOUSE);
        expect(aimOf(state)).toMatchObject({ x: 300, y: -100 });
        state.aimX = state.aimY = 0;
        adaptor.update(1);
        expect(aimOf(state)).toMatchObject({ x: 300, y: -100 });
    });

    it('places the aim point under the mouse when zoomed', () => {
        const { adaptor, state, pointer } = setUp(2);
        pointer.set(900, 300);
        adaptor.update(1);
        expect(aimOf(state)).toMatchObject({ x: 150, y: 0 });
    });

    it('keeps the pointer inside the visible area', () => {
        const { adaptor, state, pointer } = setUp();
        pointer.set(5000, -40);
        adaptor.update(1);
        expect(pointer).toMatchObject({ x: 1200, y: 0 });
        expect(aimOf(state)).toMatchObject({ x: 600, y: -300 });
    });

    it('hands aiming back to touch until the mouse moves again', () => {
        const { adaptor, state, pointer } = setUp();
        pointer.set(700, 300);
        adaptor.update(1);
        state.aimSource = AimSource.TOUCH;
        state.aimX = state.aimY = 7;
        adaptor.update(1);
        expect(aimOf(state)).toMatchObject({ x: 7, y: 7 });
    });
});
