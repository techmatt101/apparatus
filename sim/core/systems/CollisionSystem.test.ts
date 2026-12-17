import { describe, expect, it } from 'vitest';
import { CollisionSystem } from './CollisionSystem';
import { PICKUP_BEHAVIOUR, PickupCollisionBehavior } from '../../../pickups/sim/PickupCollisionBehavior';
import { Collision, CollisionLayer } from '../components/Collision';
import { Movement } from '../components/Movement';
import { Entity } from '../Entity';
import { Box } from '../../geometry/Box';
import { Circle } from '../../geometry/Circle';
import { Point } from '../../geometry/Point';
import { chunksFromRows } from '../../../mapgen/sim/testing/chunkFixtures';
import { TILE_SIZE } from '../../../contract/world/constants';
import { TileMap } from '../../world/TileMap';

interface BodyOptions {
    moves? : boolean;
    layer? : CollisionLayer;
    mask? : number;
    radius? : number;
}

const BODY_RADIUS = 21;

function body(x : number, y : number, { moves = true, layer, mask, radius } : BodyOptions = {}) {
    const entity = new Entity('Body', new Point(x, y, 0), new Box(48, 48));
    if (moves) {
        entity.addComponent(new Movement(entity.pos));
    }
    entity.addComponent(radius === undefined ? Collision.box(entity.geometry, layer, mask) : Collision.circle(new Circle(radius, entity.pos), layer, mask));
    entity.build();
    return entity;
}

/** A body that counts what touches it, through the pickup behaviour (it's the one collected). */
function countingHits(entity : Entity) {
    const hits : Entity[] = [];
    const collision = entity.components.collision!;
    const pickup = new PickupCollisionBehavior().beCollected();
    pickup.pickedUp.onClosure((by) => hits.push(by));
    collision.behaviours.set(PICKUP_BEHAVIOUR, pickup);
    collision.buildBehaviours();
    return hits;
}

function target(x : number, y : number) {
    const entity = body(x, y, { moves: false, layer: CollisionLayer.ENEMY, radius: BODY_RADIUS });
    return { entity, hits: countingHits(entity) };
}

/** A body that hits whatever counts hits (see countingHits), through the pickup behaviour (it's the collector). */
function hitting(entity : Entity) {
    const collision = entity.components.collision!;
    collision.behaviours.set(PICKUP_BEHAVIOUR, new PickupCollisionBehavior().collectAs(entity));
    collision.buildBehaviours();
}

function bulletFrom(fromX : number, fromY : number, toX : number, toY : number) {
    const bullet = new Entity('Bullet', new Point(fromX, fromY, 0), new Box(8, 5));
    const movement = bullet.addComponent(new Movement(bullet.pos));
    const collision = bullet.addComponent(Collision.point(bullet.pos, CollisionLayer.PROJECTILE, CollisionLayer.ENEMY));
    collision.behaviours.set(PICKUP_BEHAVIOUR, new PickupCollisionBehavior().collectAs(bullet));
    bullet.build();
    collision.collided.onClosure(() => {
        bullet.active = false;
    });
    movement.clearPath();
    bullet.pos.set(toX, toY);
    return bullet;
}

describe('CollisionSystem', () => {
    it('splits the push between two moving bodies', () => {
        const system = new CollisionSystem();
        const left = body(0, 0), right = body(40, 0);
        system.add(left);
        system.add(right);
        system.update(1);
        expect(left.pos.x).toBeCloseTo(-4);
        expect(right.pos.x).toBeCloseTo(44);
    });

    it('shoves the lighter of two moving bodies further', () => {
        const system = new CollisionSystem();
        const heavy = body(0, 0), light = body(40, 0);
        light.components.movement!.mass = 0.25;
        system.add(heavy);
        system.add(light);
        system.update(1);
        expect(heavy.pos.x).toBeCloseTo(-1.6);
        expect(light.pos.x).toBeCloseTo(46.4);
    });

    it('pushes only the moving body away from a static one', () => {
        const system = new CollisionSystem();
        const mover = body(0, 0), wall = body(40, 0, { moves: false });
        system.add(mover);
        system.add(wall);
        system.update(1);
        expect(mover.pos.x).toBeCloseTo(-8);
        expect(wall.pos.x).toBe(40);
    });

    it('ignores pairs whose layers do not interact', () => {
        const system = new CollisionSystem();
        const bullet = body(0, 0, { layer: CollisionLayer.PROJECTILE, mask: CollisionLayer.ENEMY });
        const player = body(10, 0, { layer: CollisionLayer.PLAYER, mask: CollisionLayer.ENEMY });
        system.add(bullet);
        system.add(player);
        system.update(1);
        expect(bullet.pos.x).toBe(0);
        expect(player.pos.x).toBe(10);
        expect(system.pairsTested).toBe(0);
    });

    it('stops a body that was used up earlier in the pass from hitting anything else', () => {
        const system = new CollisionSystem();
        const bullet = body(0, 0, { layer: CollisionLayer.PROJECTILE, mask: CollisionLayer.ENEMY });
        hitting(bullet);
        bullet.components.collision!.collided.onClosure(() => {
            bullet.active = false;
        });

        const hits : Entity[][] = [];
        for (let i = 0; i < 2; i++) {
            const struck = body(4 * i, 0, { moves: false, layer: CollisionLayer.ENEMY });
            hits.push(countingHits(struck));
            system.add(struck);
        }
        system.add(bullet);
        system.update(1);
        expect(hits[0].length + hits[1].length).toBe(1);
    });

    it('pushes moving bodies out of solid tiles and reports the hit', () => {
        const tileMap = new TileMap(chunksFromRows(['....#', '....#', '....#']));
        const system = new CollisionSystem(tileMap);
        const mover = body(4 * TILE_SIZE - 10, TILE_SIZE * 1.5);
        let hits = 0;
        mover.components.collision!.collided.onClosure(() => hits++);
        system.add(mover);
        system.update(1);
        expect(mover.pos.x).toBeCloseTo(4 * TILE_SIZE - 24);
        expect(hits).toBeGreaterThan(0);
    });
});

describe('CollisionSystem with round bodies', () => {
    it('pushes overlapping circles apart along the line between them, so crowds spread', () => {
        const system = new CollisionSystem();
        const a = body(0, 0, { radius: BODY_RADIUS }), b = body(20, 20, { radius: BODY_RADIUS });
        system.add(a);
        system.add(b);
        system.update(1);
        expect(Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y)).toBeCloseTo(BODY_RADIUS * 2);
        expect(b.pos.x - a.pos.x).toBeCloseTo(b.pos.y - a.pos.y);
    });

    it('slides a body diagonally off a wall corner instead of stopping it dead', () => {
        const tileMap = new TileMap(chunksFromRows(['....', '.#..', '....']));
        const system = new CollisionSystem(tileMap);
        const corner = { x: 2 * TILE_SIZE, y: 2 * TILE_SIZE };
        const mover = body(corner.x + 10, corner.y + 10, { radius: BODY_RADIUS });
        system.add(mover);
        system.update(1);
        expect(Math.hypot(mover.pos.x - corner.x, mover.pos.y - corner.y)).toBeCloseTo(BODY_RADIUS);
        expect(mover.pos.x - corner.x).toBeCloseTo(mover.pos.y - corner.y);
    });

    it('slides smoothly along a flat wall, without catching on the seams between tiles', () => {
        const tileMap = new TileMap(chunksFromRows(['....', '....', '####']));
        const system = new CollisionSystem(tileMap);
        const seamX = 2 * TILE_SIZE;
        const mover = body(seamX, 2 * TILE_SIZE - 15, { radius: BODY_RADIUS });
        system.add(mover);
        system.update(1);
        expect(mover.pos.x).toBeCloseTo(seamX);
        expect(mover.pos.y).toBeCloseTo(2 * TILE_SIZE - BODY_RADIUS);
    });
});

describe('CollisionSystem projectiles', () => {
    it('hits a body it would have skipped straight past in one big step', () => {
        const system = new CollisionSystem();
        const struck = target(100, 0);
        const bullet = bulletFrom(0, 0, 400, 0);
        system.add(struck.entity);
        system.add(bullet);
        system.update(1);
        expect(struck.hits).toEqual([bullet]);
        expect(bullet.active).toBe(false);
        expect(bullet.pos.x).toBeCloseTo(100 - BODY_RADIUS);
    });

    it('hits only the nearest of two bodies in its path, whatever order they were added in', () => {
        const system = new CollisionSystem();
        const far = target(300, 0), near = target(150, 0);
        system.add(far.entity);
        system.add(near.entity);
        system.add(bulletFrom(0, 0, 400, 0));
        system.update(1);
        expect(near.hits).toHaveLength(1);
        expect(far.hits).toHaveLength(0);
    });

    it('cannot skip through a wall one tile thick, stopping at its surface', () => {
        const tileMap = new TileMap(chunksFromRows(['..#....']));
        const system = new CollisionSystem(tileMap);
        const behindWall = target(5 * TILE_SIZE, TILE_SIZE / 2);
        const bullet = bulletFrom(TILE_SIZE / 2, TILE_SIZE / 2, 6 * TILE_SIZE, TILE_SIZE / 2);
        system.add(behindWall.entity);
        system.add(bullet);
        system.update(1);
        expect(bullet.active).toBe(false);
        expect(bullet.pos.x).toBeCloseTo(2 * TILE_SIZE);
        expect(behindWall.hits).toHaveLength(0);
    });

    it('flies on untouched through open space, and never shoves the bodies it misses', () => {
        const tileMap = new TileMap(chunksFromRows(['.......']));
        const system = new CollisionSystem(tileMap);
        const bystander = target(100, 60);
        const bullet = bulletFrom(0, TILE_SIZE / 2, 200, TILE_SIZE / 2);
        system.add(bystander.entity);
        system.add(bullet);
        system.update(1);
        expect(bullet.active).toBe(true);
        expect(bullet.pos.x).toBe(200);
        expect(bystander.entity.pos.y).toBe(60);
    });
});
