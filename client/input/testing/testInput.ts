import { AimSource } from '../../../contract/input/AimSource';
import type { InputTarget } from '../InputTarget';

/** A game's table of actions, as the tests use one: the keyboard's stick, a button, the menu, zooming and interacting. */
export enum TestAction {
    UP,
    DOWN,
    LEFT,
    RIGHT,
    ACTION_1,
    MENU,
    ZOOM_IN,
    ZOOM_OUT,
    INTERACT,
}

/** How many actions TestAction has. */
const TEST_ACTIONS = 9;

/** A game's record of what the player did, as the devices fill it in: the stick, the aim, and each action held. */
export class TestInputTarget implements InputTarget {
    stickX = 0;
    stickY = 0;
    aimX = 0;
    aimY = 0;
    aimSource : AimSource = AimSource.NONE;
    readonly held : boolean[] = new Array<boolean>(TEST_ACTIONS).fill(false);

    isHeld(action : number) : boolean {
        return this.held[action];
    }

    hold(action : number, isDown : boolean) : void {
        this.held[action] = isDown;
    }

    releaseAll() : void {
        for (let i = 0; i < this.held.length; i++) this.held[i] = false;
    }
}
