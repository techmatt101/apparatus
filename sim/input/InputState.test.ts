import { describe, expect, it } from 'vitest';
import { AimSource } from '../../contract/input/AimSource';
import { InputSource } from '../../contract/input/InputSource';
import { InputState } from './InputState';

/** A game's actions and on-screen buttons, as the engine sees them: numbers from 0. */
enum Action { UP, DOWN, LEFT, RIGHT, ACTION_1, INTERACT, COUNT }
enum Button { ROTAN, TEDDY, COUNT }

/** A step's input, as a game's own record of it would carry it. */
class Step implements InputSource {
    stickX : number = 0;
    stickY : number = 0;
    aimX : number = 0;
    aimY : number = 0;
    aimSource : AimSource = AimSource.NONE;
    held : boolean[] = new Array<boolean>(Action.COUNT).fill(false);
    actionButtonHeld : boolean = false;
    taps : boolean[] = new Array<boolean>(Button.COUNT).fill(false);
}

const inputState = () : InputState => new InputState(Action.COUNT, Button.COUNT);

describe('InputState', () => {
    it('tracks pressed and released actions', () => {
        const state = inputState();
        state.setKeyPress(Action.UP);
        expect(state.isKeyDown(Action.UP)).toBe(true);
        state.setKeyRelease(Action.UP);
        expect(state.isKeyDown(Action.UP)).toBe(false);
    });

    it('releases everything on reset', () => {
        const state = inputState();
        state.setKeyPress(Action.LEFT);
        state.setKeyPress(Action.ACTION_1);
        state.reset();
        expect(state.isKeyDown(Action.LEFT)).toBe(false);
        expect(state.isKeyDown(Action.ACTION_1)).toBe(false);
    });

    it("takes a step's keys, stick and taps, the taps for one step only", () => {
        const state = inputState();
        const step = new Step();
        step.held[Action.INTERACT] = true;
        step.stickX = 0.5;
        step.taps[Button.TEDDY] = true;
        state.take(step);
        expect(state.isKeyDown(Action.INTERACT)).toBe(true);
        expect(state.movementCoordinates).toMatchObject({ x: 0.5, y: 0 });
        expect(state.isTapped(Button.TEDDY)).toBe(true);
        expect(state.isTapped(Button.ROTAN)).toBe(false);
        state.endStep();
        expect(state.isTapped(Button.TEDDY)).toBe(false);
    });

    it('keeps a key held through a reset up until it has been let go', () => {
        const state = inputState();
        const step = new Step();
        step.held[Action.ACTION_1] = true;
        state.take(step);
        state.reset();
        state.take(step);
        expect(state.isKeyDown(Action.ACTION_1)).toBe(false);
        step.held[Action.ACTION_1] = false;
        state.take(step);
        step.held[Action.ACTION_1] = true;
        state.take(step);
        expect(state.isKeyDown(Action.ACTION_1)).toBe(true);
    });
});
