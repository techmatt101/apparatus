import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { Entity } from '../Entity';
import { TILE_SIZE } from '../../../contract/world/constants';

/** Something that uses the interactables it comes within reach of (see InteractionSystem). */
export class Interactor extends Component {
    reach : number = i32(TILE_SIZE / 2);
    /**
     * Which interactables this one uses, as whoever builds it says: none unless told. One it doesn't use
     * can still be the nearest (its `target`), and is left be.
     */
    uses : (thing : Entity) => boolean = () => false;
    target : Entity | null = null;
    wantsToInteract : boolean = true;

    update(dt : number) : void {
    }

    build(components : ComponentDirectory) : void {
        components.interactor = this;
    }
}
