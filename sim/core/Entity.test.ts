import { describe, expect, it } from 'vitest';
import { Component } from './components/Component';
import type { ComponentDirectory } from './components/ComponentDirectory';
import { Movement } from './components/Movement';
import { Entity, isOn } from './Entity';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { poolOf } from '../testing/roles';
import { GameSlots, SlotsOf } from './components/GameSlots';
import { DebugShapeKind, DebugShapeList } from '../../contract/frame/DebugShapeList';

/** A module's component: it goes in the game's slot for it. */
class Glow extends Component {
    build(components : ComponentDirectory) {
        components.toGameSlot(this);
    }

    drawDebug(debug : DebugShapeList) {
        debug.use(0xffcc00).circle(1, 2, 3);
    }
}

/** What a module that reads glows asks of a game's slots. */
interface GlowSlots {
    glow : Glow | null;
}

class TestSlots extends GameSlots implements GlowSlots {
    glow : Glow | null = null;
    taken = 0;

    take(component : Component) {
        this.taken++;
        if (component instanceof Glow) this.glow = component;
    }
}

class TestGlowSlots extends SlotsOf<GlowSlots> {
    of(components : ComponentDirectory) : GlowSlots {
        return components.game as TestSlots;
    }
}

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

    it('keeps a numeric kind beside its type, 0 if none is said', () => {
        expect(entity().kind).toBe(0);
        expect(new Entity('Test', new Point(0, 0, 0), new Box(1, 1), 7).kind).toBe(7);
    });

    it('puts a module\'s component in the game\'s slot for it, where a module reads it through the game\'s SlotsOf', () => {
        const subject = entity();
        const slots = subject.components.game = new TestSlots();
        const glow = subject.addComponent(new Glow());
        expect(slots.glow).toBe(glow);
        expect(new TestGlowSlots().of(subject.components).glow).toBe(glow);
        subject.build();
        expect(slots.taken).toBe(2);
    });

    it('cannot take a module\'s component with no game slots', () => {
        expect(() => entity().addComponent(new Glow())).toThrow();
    });

    it('has its active components say what the debug view shows, and none while it is inactive', () => {
        const subject = entity();
        subject.components.game = new TestSlots();
        subject.addComponent(new Glow());
        const debug = new DebugShapeList();
        subject.drawDebug(debug);
        expect(debug.count).toBe(1);
        subject.active = false;
        subject.drawDebug(debug);
        expect(debug.count).toBe(1);
        expect(debug.numbers[0]).toBe(DebugShapeKind.CIRCLE);
    });
});
