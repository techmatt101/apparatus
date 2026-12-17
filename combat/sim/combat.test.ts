import { describe, expect, it } from 'vitest';
import { Health } from './Health';
import { Damage } from './Damage';
import { DamageCollisionBehaviour } from './DamageCollisionBehaviour';
import type { CombatSlots } from './CombatSlots';
import { Collision, CollisionLayer } from '../../sim/core/components/Collision';
import { Component } from '../../sim/core/components/Component';
import { GameSlots } from '../../sim/core/components/GameSlots';
import { Entity } from '../../sim/core/Entity';
import { Box } from '../../sim/geometry/Box';
import { Point } from '../../sim/geometry/Point';
import { Circle } from '../../sim/geometry/Circle';
import { Movement } from '../../sim/core/components/Movement';
import { CollisionSystem } from '../../sim/core/systems/CollisionSystem';
import { TileMap } from '../../sim/world/TileMap';
import { TILE_SIZE } from '../../contract/world/constants';
import { chunksFromRows } from '../../mapgen/sim/testing/chunkFixtures';

/** Two kinds of hurt, as a game numbers them. */
const BITE = 0;
const SHOT = 1;

class TestSlots extends GameSlots implements CombatSlots {
    health : Health | null = null;
    damage : Damage | null = null;

    take(component : Component) {
        if (component instanceof Health) this.health = component;
        else if (component instanceof Damage) this.damage = component;
    }
}

function deathsOf(health : Health) {
    const deaths = { count: 0 };
    health.died.onClosure(() => deaths.count++);
    return deaths;
}

describe('Health', () => {
    it('dies once when it drops to zero, and can be revived with set', () => {
        const health = new Health(10);
        const deaths = deathsOf(health);
        health.take(4);
        expect(health.value).toBe(6);
        health.take(10);
        health.take(10);
        expect(deaths.count).toBe(1);
        health.set(100);
        expect(health.value).toBe(100);
        expect(health.isDead).toBe(false);
        health.take(100);
        expect(deaths.count).toBe(2);
    });

    it('stops telling a listener taken off', () => {
        const health = new Health(1);
        let deaths = 0;
        const listener = health.died.onClosure(() => deaths++);
        health.died.off(listener);
        health.take(5);
        expect(deaths).toBe(0);
    });

    it('goes with its damage into the game\'s slots for them', () => {
        const entity = new Entity('Test', new Point(0, 0, 0), new Box(10, 10));
        const slots = entity.components.game = new TestSlots();
        const health = entity.addComponent(new Health());
        const damage = entity.addComponent(new Damage());
        expect([slots.health, slots.damage]).toEqual([health, damage]);
    });
});

describe('Damage', () => {
    it('is ready again once its cooldown has elapsed', () => {
        const damage = new Damage(6, 1);
        expect(damage.isReady).toBe(true);
        damage.dealt();
        expect(damage.isReady).toBe(false);
        damage.update(0.6);
        expect(damage.isReady).toBe(false);
        damage.update(0.6);
        expect(damage.isReady).toBe(true);
    });
});

describe('DamageCollisionBehaviour', () => {
    it('lets the attacker hurt the defender no faster than its cooldown', () => {
        const health = new Health(100);
        const damage = new Damage(6, 1);
        const attacker = new DamageCollisionBehaviour().inflictDamage(damage);
        const defender = new DamageCollisionBehaviour().acceptDamage(health);
        attacker.action(defender);
        attacker.action(defender);
        expect(health.value).toBe(94);
        damage.update(1);
        attacker.action(defender);
        expect(health.value).toBe(88);
    });

    it('hurts by touch in whichever direction is dominant, only for a kind of hurt both bodies have', () => {
        const health = new Health(100);
        const biter = Collision.box(new Box(10, 10)), bitten = Collision.box(new Box(10, 10));
        biter.behaviours.set(BITE, new DamageCollisionBehaviour().inflictDamage(new Damage(5)));
        bitten.behaviours.set(BITE, new DamageCollisionBehaviour().acceptDamage(health));
        biter.buildBehaviours();
        bitten.buildBehaviours();
        bitten.testBehaviours(biter);
        expect(health.value).toBe(95);

        const shooter = Collision.box(new Box(10, 10));
        shooter.behaviours.set(SHOT, new DamageCollisionBehaviour().inflictDamage(new Damage(50)));
        shooter.buildBehaviours();
        shooter.testBehaviours(bitten);
        expect(health.value).toBe(95);
    });
});

describe('DamageCollisionBehaviour through the CollisionSystem', () => {
    const BODY_RADIUS = 21;

    /** A body that stands still and takes shots out of its 100 health. */
    function target(x : number, y : number, radius : number | null = BODY_RADIUS) {
        const entity = new Entity('Body', new Point(x, y, 0), new Box(48, 48));
        entity.components.game = new TestSlots();
        const health = entity.addComponent(new Health(100));
        const collision = entity.addComponent(radius === null
            ? Collision.box(entity.geometry, CollisionLayer.ENEMY)
            : Collision.circle(new Circle(radius, entity.pos), CollisionLayer.ENEMY));
        collision.behaviours.set(SHOT, new DamageCollisionBehaviour().acceptDamage(health));
        entity.build();
        return { entity, health };
    }

    /** A shot of 30 that hits enemies and is used up by its first hit; set to move this step from one point to another. */
    function bulletFrom(fromX : number, fromY : number, toX : number, toY : number) {
        const bullet = new Entity('Bullet', new Point(fromX, fromY, 0), new Box(8, 5));
        bullet.components.game = new TestSlots();
        const movement = bullet.addComponent(new Movement(bullet.pos));
        const collision = bullet.addComponent(Collision.point(bullet.pos, CollisionLayer.PROJECTILE, CollisionLayer.ENEMY));
        collision.behaviours.set(SHOT, new DamageCollisionBehaviour().inflictDamage(bullet.addComponent(new Damage(30))));
        bullet.build();
        collision.collided.onClosure(() => {
            bullet.active = false;
        });
        movement.clearPath();
        bullet.pos.set(toX, toY);
        return bullet;
    }

    it('lets a body used up by its first hit in the pass hurt nothing else', () => {
        const system = new CollisionSystem();
        const bullet = new Entity('Bullet', new Point(0, 0, 0), new Box(48, 48));
        bullet.components.game = new TestSlots();
        bullet.addComponent(new Movement(bullet.pos));
        const collision = bullet.addComponent(Collision.box(bullet.geometry, CollisionLayer.PROJECTILE, CollisionLayer.ENEMY));
        collision.behaviours.set(SHOT, new DamageCollisionBehaviour().inflictDamage(bullet.addComponent(new Damage(30))));
        bullet.build();
        collision.collided.onClosure(() => {
            bullet.active = false;
        });
        const struck = [target(0, 0, null), target(4, 0, null)];
        for (const body of struck) system.add(body.entity);
        system.add(bullet);
        system.update(1);
        expect(struck[0].health.value + struck[1].health.value).toBe(170);
    });

    it('hurts a body it would have skipped straight past in one big step', () => {
        const system = new CollisionSystem();
        const struck = target(100, 0);
        const bullet = bulletFrom(0, 0, 400, 0);
        system.add(struck.entity);
        system.add(bullet);
        system.update(1);
        expect(struck.health.value).toBe(70);
        expect(bullet.active).toBe(false);
        expect(bullet.pos.x).toBeCloseTo(100 - BODY_RADIUS);
    });

    it('hurts only the nearest of two bodies in its path, whatever order they were added in', () => {
        const system = new CollisionSystem();
        const far = target(300, 0), near = target(150, 0);
        system.add(far.entity);
        system.add(near.entity);
        system.add(bulletFrom(0, 0, 400, 0));
        system.update(1);
        expect(near.health.value).toBe(70);
        expect(far.health.value).toBe(100);
    });

    it('cannot hurt through a wall one tile thick, stopping at its surface', () => {
        const system = new CollisionSystem(new TileMap(chunksFromRows(['..#....'])));
        const behindWall = target(5 * TILE_SIZE, TILE_SIZE / 2);
        const bullet = bulletFrom(TILE_SIZE / 2, TILE_SIZE / 2, 6 * TILE_SIZE, TILE_SIZE / 2);
        system.add(behindWall.entity);
        system.add(bullet);
        system.update(1);
        expect(bullet.active).toBe(false);
        expect(bullet.pos.x).toBeCloseTo(2 * TILE_SIZE);
        expect(behindWall.health.value).toBe(100);
    });
});
