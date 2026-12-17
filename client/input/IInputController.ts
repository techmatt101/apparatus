import type { InputTarget } from './InputTarget';
import type { KeyBindings } from './KeyMapper';

/** A device filling in the game's record of the step (an `InputTarget`): its keys as they go down and up, and its stick and aim each frame (`update`). */
export interface IInputController {
    load(frame : InputTarget) : void;
    loadKeyBindings(bindings : KeyBindings) : void;
    update(dt : number) : void;
}
