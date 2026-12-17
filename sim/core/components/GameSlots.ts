import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';

/**
 * A game's own slots on an entity's ComponentDirectory (`components.game`), for the components the kernel has no
 * slot for: the game's own and an optional module's (a light, a health). The game subclasses it with one typed field
 * per kind it has, and reads them with one downcast (`entity.components.game as MySlots`). A module's component puts
 * itself in its slot through `take`, which the game's subclass answers for each kind it has (by `instanceof`); a
 * module that reads a slot defines an interface of the slots it needs (`LightSlots`, say), which the game's subclass
 * implements and hands to the module through a SlotsOf the game writes. The kernel never names any of them.
 */
export abstract class GameSlots {
    /** Puts `component` in its slot here (`components.toGameSlot` from a module's `build`). A kind it has no slot for is a mistake. */
    abstract take(component : Component) : void;
}

/**
 * How a module finds the slots it needs (`S`, an interface of its own the game's GameSlots implements) on an entity's
 * directory: written by the game, which knows its own subclass (`return components.game as MySlots`). A module takes
 * one where it's made (its system, its factory), and asks it only of entities it was handed.
 */
export abstract class SlotsOf<S> {
    abstract of(components : ComponentDirectory) : S;
}
