// The components are imported for their types only, so the JavaScript drops these imports and the cycle
// (each component names this directory) never reaches module loading.
import { AI } from './AI';
import { Animator } from './Animator';
import { Collision } from './Collision';
import { Fling } from './Fling';
import { InputControl } from './InputControl';
import { Interactable } from './Interactable';
import { Interactor } from './Interactor';
import { Material } from './Material';
import { Movement } from './Movement';
import { Door } from '../../doors/Door';
import { Component } from './Component';
import { GameSlots } from './GameSlots';

/**
 * An entity's components, one slot per kind, null where it has none: `entity.components.movement`. A component
 * puts itself in its slot as it's added (Component.build). A kind of thing built on the kernel (a door) has its
 * slot here too: this is the one file of the kernel that names it.
 */
export class ComponentDirectory {
    controller : InputControl | null = null;
    ai : AI | null = null;
    collision : Collision | null = null;
    material : Material | null = null;
    movement : Movement | null = null;
    interactor : Interactor | null = null;
    interactable : Interactable | null = null;
    animator : Animator | null = null;
    fling : Fling | null = null;
    door : Door | null = null;
    /** The game's own slots (its subclass of GameSlots), for its components and its modules': null for an entity with none. */
    game : GameSlots | null = null;

    /** Puts a module's or the game's component in the game's slot for it (GameSlots.take): from its `build`. */
    toGameSlot(component : Component) : void {
        const game = this.game;
        if (game === null) throw new Error('This entity has no game slots for its component (components.game)');
        game.take(component);
    }
}
