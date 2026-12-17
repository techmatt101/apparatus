import { DebugShapeList } from '../../../contract/frame/DebugShapeList';

/** A mind: `think` now and then (see AISystem) to decide what to do, `update` every frame to do it. */
export interface IAI {
    think() : void;
    update(dt : number) : void;
    reset() : void;
    /** What the debug view shows of what it's thinking (nothing, if it has nothing to show). */
    drawDebug(debug : DebugShapeList) : void;
}
