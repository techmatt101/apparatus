import { describe, expect, it } from 'vitest';
import { Collision, TOUCHING_DEBUG_COLOUR, UNTOUCHED_DEBUG_COLOUR } from './Collision';
import { AI } from './AI';
import { Entity } from '../Entity';
import { CollisionSystem } from '../systems/CollisionSystem';
import { Point } from '../../geometry/Point';
import { IAI } from '../ai/IAI';
import { Box } from '../../geometry/Box';
import { Circle } from '../../geometry/Circle';
import { Vector } from '../../geometry/Vector';
import { DebugShapeAt, DebugShapeKind, DebugShapeList } from '../../../contract/frame/DebugShapeList';

function shapeOf(debug : DebugShapeList, i : number) : number[] {
    return [DebugShapeAt.KIND, DebugShapeAt.COLOUR, DebugShapeAt.A, DebugShapeAt.B, DebugShapeAt.C, DebugShapeAt.D].map((at) => debug.numberAt(i, at));
}

class Pondering implements IAI {
    think() : void {}
    update(dt : number) : void {}
    reset() : void {}
    drawDebug(debug : DebugShapeList) : void {
        debug.dot(1, 2, 3);
    }
}

describe('Collision in the debug view', () => {
    it('draws its circle red until it touches something, yellow from then until the collision system next runs', () => {
        const entity = new Entity('body', new Point(10, 20, 0), new Box(10, 10));
        const collision = entity.addComponent(Collision.circle(new Circle(5, entity.pos)));
        entity.build();
        const system = new CollisionSystem();
        system.add(entity);
        const debug = new DebugShapeList();
        collision.drawDebug(debug);
        collision.setAsCollided();
        collision.drawDebug(debug);
        system.update(1);
        collision.drawDebug(debug);
        expect(shapeOf(debug, 0)).toEqual([DebugShapeKind.CIRCLE, UNTOUCHED_DEBUG_COLOUR, 10, 20, 5, 0]);
        expect(shapeOf(debug, 1)[1]).toBe(TOUCHING_DEBUG_COLOUR);
        expect(shapeOf(debug, 2)[1]).toBe(UNTOUCHED_DEBUG_COLOUR);
    });

    it('draws a box body as its box and a point body as a small square round it', () => {
        const debug = new DebugShapeList();
        Collision.box(new Box(8, 4, new Vector(10, 20))).drawDebug(debug);
        Collision.point(new Vector(30, 40)).drawDebug(debug);
        expect(shapeOf(debug, 0)).toEqual([DebugShapeKind.BOX, UNTOUCHED_DEBUG_COLOUR, 6, 18, 8, 4]);
        expect(shapeOf(debug, 1)).toEqual([DebugShapeKind.BOX, UNTOUCHED_DEBUG_COLOUR, 27, 37, 6, 6]);
    });

    it('forgets it touched anything when it is reset', () => {
        const collision = Collision.point(new Vector(0, 0));
        collision.setAsCollided();
        collision.reset();
        expect(collision.isTouching).toBe(false);
    });
});

describe('AI in the debug view', () => {
    it('shows what its mind draws', () => {
        const debug = new DebugShapeList();
        new AI(new Pondering()).drawDebug(debug);
        expect(shapeOf(debug, 0).slice(0, 1)).toEqual([DebugShapeKind.DOT]);
    });
});
