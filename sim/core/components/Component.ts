import { ComponentDirectory } from './ComponentDirectory';
import { DebugShapeList } from '../../../contract/frame/DebugShapeList';

/** One piece of an entity's state and the behaviour that changes it, found in its slot on the entity's ComponentDirectory. */
export abstract class Component {
    active : boolean = true;

    update(dt : number) : void {}

    /** Back as it was made, for an entity taken from its pool again. */
    reset() : void {}

    /** Says what the debug view shows of it (its body, its reach, its plans), in world units. Nothing unless it says. */
    drawDebug(debug : DebugShapeList) : void {}

    /** Puts itself in its slot on the directory (`components.movement = this`). */
    abstract build(components : ComponentDirectory) : void;
}
