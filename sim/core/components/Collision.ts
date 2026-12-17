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

export class Collision extends Component implements HashBounds {
    behaviours : CollisionBehaviourList = new CollisionBehaviourList();
    layer : CollisionLayer;
    mask : number;
    shape : CollisionShape;
    pos : Vector;
    isTrigger : boolean = false;
    /** It touched something (see CollisionSystem). */
    readonly collided : Signal0 = new Signal0();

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

    build(components : ComponentDirectory) : void {
        components.collision = this;
        this.buildBehaviours();
    }
}
