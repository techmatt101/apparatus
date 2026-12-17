import { CollisionBehaviourList } from '../CollisionBehaviourList';
import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { Signal0 } from '../../util/Signal';
import { Box } from '../../geometry/Box';
import { Circle } from '../../geometry/Circle';
import { IVector } from '../../../contract/world/IVector';
import { NO_HIT, segmentBoxEntry, segmentCircleEntry, separateBoxes, separateCircleFromBox, separateCircles } from '../../geometry/overlap';
import { Vector } from '../../geometry/Vector';
import { HashBounds } from '../../geometry/SpatialHash';
import { DebugShapeList } from '../../../contract/frame/DebugShapeList';

export enum CollisionLayer {
    DEFAULT = 1,
    PLAYER = 2,
    ENEMY = 4,
    PROJECTILE = 8,
    PROP = 16,
    PICKUP = 32,
}

export enum CollisionShape {
    BOX,
    CIRCLE,
    POINT,
}

export const COLLIDES_WITH_EVERYTHING : number = 0xffff;
/** The debug view's colours for a body: one that touched something this step, and one that didn't. */
export const TOUCHING_DEBUG_COLOUR : number = 0xffff00;
export const UNTOUCHED_DEBUG_COLOUR : number = 0xff0000;
/** How far a point body's square reaches either side of it in the debug view. */
const POINT_DEBUG_REACH : number = 3;

export class Collision extends Component implements HashBounds {
    behaviours : CollisionBehaviourList = new CollisionBehaviourList();
    layer : CollisionLayer;
    mask : number;
    shape : CollisionShape;
    pos : Vector;
    isTrigger : boolean = false;
    /** It touched something (see CollisionSystem). */
    readonly collided : Signal0 = new Signal0();
    /** Whether it has touched something since its entity's components last updated (for the debug view). */
    isTouching : boolean = false;

    private boxShape : Box | null;
    private circleShape : Circle | null;
    private scratchPush : Vector = new Vector(0, 0);
    /** Whether it tests its behaviours, as they were when it was last built. */
    private testsBehaviours : boolean = false;

    /** A round body, which moves with the circle's pos. */
    static circle(circle : Circle, layer : CollisionLayer = CollisionLayer.DEFAULT, mask : number = COLLIDES_WITH_EVERYTHING) : Collision {
        return new Collision(CollisionShape.CIRCLE, circle.pos, null, circle, layer, mask);
    }

    /** A square-cornered body, which moves with the box's pos. */
    static box(box : Box, layer : CollisionLayer = CollisionLayer.DEFAULT, mask : number = COLLIDES_WITH_EVERYTHING) : Collision {
        return new Collision(CollisionShape.BOX, box.pos, box, null, layer, mask);
    }

    /** A body with no size, at this point. */
    static point(pos : Vector, layer : CollisionLayer = CollisionLayer.DEFAULT, mask : number = COLLIDES_WITH_EVERYTHING) : Collision {
        return new Collision(CollisionShape.POINT, pos, null, null, layer, mask);
    }

    private constructor(shape : CollisionShape, pos : Vector, box : Box | null, circle : Circle | null, layer : CollisionLayer, mask : number) {
        super();
        this.layer = layer;
        this.mask = mask;
        this.boxShape = box;
        this.circleShape = circle;
        this.shape = shape;
        this.pos = pos;
    }

    get radius() : number {
        const circle = this.circleShape;
        return circle !== null ? circle.radius : 0;
    }

    /** Resizes a round body (a box keeps its size). */
    set radius(radius : number) {
        const circle = this.circleShape;
        if (circle !== null) circle.radius = radius;
    }

    get halfWidth() : number {
        const box = this.boxShape;
        return box === null ? this.radius : box.width / 2;
    }

    get halfHeight() : number {
        const box = this.boxShape;
        return box === null ? this.radius : box.height / 2;
    }

    canCollideWith(other : Collision) : boolean {
        return (i32(this.mask) & i32(other.layer)) !== 0 && (i32(other.mask) & i32(this.layer)) !== 0;
    }

    setAsCollided() : void {
        this.isTouching = true;
        this.collided.emit();
    }

    test(collision : Collision) : boolean {
        return this.separationFrom(collision, this.scratchPush);
    }

    separationFrom(other : Collision, push : Vector) : boolean {
        const otherBox = other.boxShape, otherCircle = other.circleShape;
        if (otherBox !== null) {
            return this.separationFromBox(otherBox, push);
        }
        if (otherCircle === null) return false;
        const circle = this.circleShape, box = this.boxShape;
        if (circle !== null) {
            return separateCircles(circle, otherCircle, push);
        }
        if (box === null || !separateCircleFromBox(otherCircle, box, push)) return false;
        push.reverse();
        return true;
    }

    separationFromBox(box : Box, push : Vector) : boolean {
        const circle = this.circleShape, ownBox = this.boxShape;
        if (circle !== null) {
            return separateCircleFromBox(circle, box, push);
        }
        if (ownBox !== null) {
            return separateBoxes(ownBox, box, push);
        }
        return false;
    }

    entryAlong(from : IVector, to : IVector) : number {
        const circle = this.circleShape, box = this.boxShape;
        if (circle !== null) {
            return segmentCircleEntry(from, to, circle);
        }
        if (box !== null) {
            return segmentBoxEntry(from, to, box);
        }
        return NO_HIT;
    }

    testBehaviours(collision : Collision) : void {
        if (!this.testsBehaviours) return;
        const ours = this.behaviours.kinds, theirs = collision.behaviours.kinds;
        for (let kind = 0; kind < ours.length && kind < theirs.length; kind++) {
            const our = ours[kind], their = theirs[kind];
            if (our === null || their === null) continue;
            if (our.dominant && their.passive) {
                our.action(their);
            }
            if (their.dominant && our.passive) {
                their.action(our);
            }
        }
    }

    buildBehaviours() : void {
        this.testsBehaviours = this.behaviours.hasAny;
    }

    update(dt : number) : void {
        this.isTouching = false;
    }

    reset() : void {
        this.isTouching = false;
    }

    /** Its shape in the debug view: yellow if it touched something this step, red if not; a point body as a small square. */
    drawDebug(debug : DebugShapeList) : void {
        debug.use(this.isTouching ? TOUCHING_DEBUG_COLOUR : UNTOUCHED_DEBUG_COLOUR);
        const circle = this.circleShape, box = this.boxShape;
        if (circle !== null) {
            debug.circle(this.pos.x, this.pos.y, circle.radius);
        } else if (box !== null) {
            debug.box(box.left, box.top, box.width, box.height);
        } else {
            debug.box(this.pos.x - POINT_DEBUG_REACH, this.pos.y - POINT_DEBUG_REACH, POINT_DEBUG_REACH * 2, POINT_DEBUG_REACH * 2);
        }
    }

    build(components : ComponentDirectory) : void {
        components.collision = this;
        this.buildBehaviours();
    }
}
