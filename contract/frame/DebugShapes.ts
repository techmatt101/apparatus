/** What a body collides as, for its colour in the debug view. */
export enum DebugLayer {
    OTHER,
    PLAYER,
    ENEMY,
    PROP,
    PICKUP,
}

/** A body's shape, as the debug view outlines it. */
export enum DebugShape {
    /** A point: nothing to outline. */
    NONE,
    CIRCLE,
    BOX,
}

/** One collision body that's on (its entity's and its own), as the debug view outlines it. */
export class DebugBodyView {
    /** What it collides as (a DebugLayer), and whether it only notices what passes through (a trigger: dashed). */
    layer : number = 0;
    isTrigger : boolean = false;
    /** Its shape (a DebugShape), where its middle is, its radius, and a box's half sizes. */
    shape : number = 0;
    x : number = 0;
    y : number = 0;
    radius : number = 0;
    halfWidth : number = 0;
    halfHeight : number = 0;
    /** A piece of furniture: a circle of its radius round where its body stands lifted off the floor (`propX`, `propY`). */
    isProp : boolean = false;
    propX : number = 0;
    propY : number = 0;
}

/** One zombie, as the debug view labels it. */
export class DebugZombieView {
    /** Where it stands, and the middle of its hurt circle, lifted off the floor. */
    x : number = 0;
    y : number = 0;
    hurtY : number = 0;
    /** Its mood (a ZombieMood), and whether it's chasing her. */
    mood : number = 0;
    isChasing : boolean = false;
    /** Eating what it took, and how long it has left to eat it (game time). */
    isEating : boolean = false;
    eatLeft : number = 0;
}

/**
 * What the debug view draws this frame (`frame.debug`): filled only while the debug view is on (the app
 * says so: `FrameBuilder.describesDebug`), so a world nobody's debugging pays nothing for it. Every
 * collision body that's on, where Bubu stands and the way she faces (her rotan's own record is
 * `frame.views.bubu.rotan`), each zombie's mood, and the counts for the stats box.
 */
export class DebugShapes {
    /** Filled this frame: nothing else here is to be read while it isn't. */
    shown : boolean = false;
    /** How many of `bodies` this frame has, in the level's order. */
    bodyCount : number = 0;
    bodies : DebugBodyView[] = [];
    /** Where Bubu stands, and the way she faces. */
    playerX : number = 0;
    playerY : number = 0;
    playerFacing : number = 0;
    /** How many of `zombies` this frame has, in the spawner's order. */
    zombieCount : number = 0;
    zombies : DebugZombieView[] = [];
    /** How many entities there are, and how many of them are about. */
    entities : number = 0;
    activeEntities : number = 0;
    /** How much what she carries tempts the zombies, 0 to 1. */
    heat : number = 0;
}
