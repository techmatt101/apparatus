import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';

/**
 * What moves an entity's picture as it goes (a bob, a breath, a waddle): the kernel's one animator slot
 * (`components.animator`). Where it is in its cycle is `phase`, which a step's digest reads; what it does with it
 * is the subclass's (a character's, `CharacterAnimator`).
 */
export abstract class Animator extends Component {
    /** Where it is in its cycle, in radians. */
    phase : number = 0;

    build(components : ComponentDirectory) : void {
        components.animator = this;
    }
}
