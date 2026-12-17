import { Entity } from '../../sim/core/Entity';
import { Level } from '../../sim/core/level/Level';
import { Systems } from '../../sim/core/Systems';
import { LogicSystem } from '../../sim/core/systems/LogicSystem';
import { CollisionSystem } from '../../sim/core/systems/CollisionSystem';
import { Collision } from '../../sim/core/components/Collision';
import { Movement } from '../../sim/core/components/Movement';
import { Box } from '../../sim/geometry/Box';
import { Point } from '../../sim/geometry/Point';
import { BodyFrame, NUMBERS_PER_BODY } from '../contract/BodyFrame';

/** The type every bench body has. */
export const BENCH_BODY_TYPE = 'BenchBody';

/**
 * The engine's stress scene: boxes of one size, all added at the same spot, pushing each other apart through the
 * collision system as more are added. It has no world, no lights and no rules; a game's bench entry adds bodies while its
 * frames keep up (`BodyRamp`), steps it and draws it (`BodyDrawing`), to see how many bodies the engine carries.
 */
export class BodyBench {
    readonly systems : Systems<Entity> = new Systems<Entity>();
    level! : Level;
    readonly bodies : Entity[] = [];
    private bodyWidth : number;
    private bodyHeight : number;
    private startX : number;
    private startY : number;

    /** Bodies `bodyWidth` by `bodyHeight`, each added with the middle of its box at (`startX`, `startY`). */
    constructor(bodyWidth : number, bodyHeight : number, startX : number = 0, startY : number = 0) {
        this.bodyWidth = bodyWidth;
        this.bodyHeight = bodyHeight;
        this.startX = startX;
        this.startY = startY;
        this.systems.schedule(new LogicSystem());
        this.systems.schedule(new CollisionSystem());
        this.level = new Level(this.systems);
    }

    /** Adds `count` bodies at the start spot, after the ones it has. */
    addBodies(count : i32) : void {
        for (let i = 0; i < count; i++) {
            const body = new Entity(BENCH_BODY_TYPE, new Point(this.startX, this.startY, 0), new Box(this.bodyWidth, this.bodyHeight));
            body.addComponent(new Movement(body.pos));
            body.addComponent(Collision.box(body.geometry));
            body.build();
            this.level.addEntity(body);
            this.bodies.push(body);
        }
    }

    update(dt : number) : void {
        this.systems.update(dt);
    }

    /** Writes where every body is, in the order they were added. */
    writeFrame(frame : BodyFrame) : void {
        const bodies = this.bodies;
        frame.holdBodies(bodies.length);
        const numbers = frame.numbers;
        for (let i = 0; i < bodies.length; i++) {
            numbers[i * NUMBERS_PER_BODY] = bodies[i].pos.x;
            numbers[i * NUMBERS_PER_BODY + 1] = bodies[i].pos.y;
        }
        frame.count = bodies.length;
    }
}
