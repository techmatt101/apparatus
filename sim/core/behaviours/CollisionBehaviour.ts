import { Entity } from '../Entity';

/**
 * Something a collision does besides push, between two bodies that both have a behaviour of the same kind (see
 * CollisionBehaviourList): when they touch, a dominant one acts on a passive one (`action`), which reacts to the
 * dominant one's entity (`reaction`). A kind of behaviour is a module's or a game's (a pickup's, `pickups`).
 */
export abstract class CollisionBehaviour {
    dominant : boolean = false;
    passive : boolean = false;

    abstract action(opposing : CollisionBehaviour) : void;

    abstract reaction(data : Entity) : void;
}
