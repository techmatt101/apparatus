import { describe, expect, it } from 'vitest';
import { Component } from './components/Component';
import type { ComponentDirectory } from './components/ComponentDirectory';
import { Movement } from './components/Movement';
import { Entity, isOn } from './Entity';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { poolOf } from '../testing/roles';

class Probe extends Component {
    updates : number[] = [];
    resets = 0;
    builds = 0;

    constructor() {
        super();
        this.active = false;
    }

    update(dt : number) {
        this.updates.push(dt);
    }

    reset() {
        this.resets++;
    }

    build(components : ComponentDirectory) {
        this.builds++;
        void components;
    }
}

function entity() {
    return new Entity('Test', new Point(5, 6, 0), new Box(10, 10));
}

describe('Entity', () => {
    it('shares its position with its geometry', () => {
        const subject = entity();
        subject.pos.set(20, 30);
        expect(subject.geometry.pos).toBe(subject.pos);
    });

    it('puts added components in their slots, and has none where none was added', () => {
        const subject = entity();
        const movement = subject.addComponent(new Movement(subject.pos));
        expect(subject.components.movement).toBe(movement);
        expect(subject.components.fling).toBe(null);
    });

    it('activates components on build and only updates active ones while the entity is active', () => {
        const subject = entity();
        const probe = subject.addComponent(new Probe());
        subject.update(1);
        expect(probe.updates).toEqual([]);
        subject.build();
        subject.update(2);
        expect(probe.updates).toEqual([2]);
        subject.active = false;
        subject.update(3);
        expect(probe.updates).toEqual([2]);
    });

    it('only reports active components while the entity itself is active', () => {
        const subject = entity();
        subject.addComponent(new Movement(subject.pos));
        expect(isOn(subject, subject.components.movement)).toBe(true);
        subject.active = false;
        expect(isOn(subject, subject.components.movement)).toBe(false);
    });

    it('stops updating and goes back to its pool when released', () => {
        const subject = entity();
        const probe = subject.addComponent(new Probe());
        subject.build();
        subject.release();
        subject.update(1);
        expect([subject.active, subject.available]).toEqual([false, true]);
        expect(probe.updates).toEqual([]);
    });

    it('is acquired from its pool again once released, reset', () => {
        const subject = entity();
        const probe = subject.addComponent(new Probe());
        const pool = poolOf(() => subject);
        expect(pool.acquire()).toBe(subject);
        subject.release();
        expect(pool.acquire()).toBe(subject);
        expect([subject.active, subject.available, probe.resets]).toEqual([true, false, 2]);
    });

    it('reactivates and resets every component when reused', () => {
        const subject = entity();
        const probe = subject.addComponent(new Probe());
        subject.active = false;
        subject.reset();
        expect(subject.active).toBe(true);
        expect(probe.resets).toBe(1);
    });
});
