import { describe, expect, it } from 'vitest';
import { Health } from './Health';
import { Damage } from './Damage';
import { DamageCollisionBehaviour } from './DamageCollisionBehaviour';
import type { CombatSlots } from './CombatSlots';
import { Collision } from '../../sim/core/components/Collision';
import { Component } from '../../sim/core/components/Component';
import { GameSlots } from '../../sim/core/components/GameSlots';
import { Entity } from '../../sim/core/Entity';
import { Box } from '../../sim/geometry/Box';
import { Point } from '../../sim/geometry/Point';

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
