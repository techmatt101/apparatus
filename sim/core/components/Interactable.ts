import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { Entity } from '../Entity';
import { Signal } from '../../util/Signal';

/** Something an interactor uses when it's the nearest in reach and one that interactor uses (see InteractionSystem). */
export class Interactable extends Component {
    /** Announces who used it: whoever builds it listens, and nothing happens unless one does. */
    readonly used : Signal<Entity> = new Signal<Entity>();

    update(dt : number) : void {
    }

    build(components : ComponentDirectory) : void {
        components.interactable = this;
    }
}
