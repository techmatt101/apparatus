import { describe, expect, it } from 'vitest';
import { InteractionSystem } from './InteractionSystem';
import { Interactable } from '../components/Interactable';
import { Interactor } from '../components/Interactor';
import { Entity } from '../Entity';
import { Box } from '../../geometry/Box';
import { Point } from '../../geometry/Point';
import { TILE_SIZE } from '../../../contract/world/constants';

function actorAt(x : number, y : number, uses : (thing : Entity) => boolean = () => true) {
    const entity = new Entity('Actor', new Point(x, y, 0), new Box(10, 10));
    entity.addComponent(new Interactor()).uses = uses;
    entity.build();
    return entity;
}

/** An interactable box that notes who used it. */
function thingAt(x : number, y : number, type = 'Thing') {
    const entity = new Entity(type, new Point(x, y, 0), new Box(TILE_SIZE, TILE_SIZE));
    const usedBy : Entity[] = [];
    entity.addComponent(new Interactable()).used.onClosure((by) => usedBy.push(by));
    entity.build();
    return { entity, usedBy };
}

function systemWith(...entities : Entity[]) {
    const system = new InteractionSystem();
    for (const entity of entities) system.add(entity);
    return system;
}

describe('InteractionSystem', () => {
    it('uses the nearest interactable in reach every frame, telling it who by', () => {
        const actor = actorAt(0, 0);
        const near = thingAt(TILE_SIZE / 2 + 5, 0);
        const far = thingAt(TILE_SIZE / 2 + 15, 0);
        const system = systemWith(actor, far.entity, near.entity);
        system.update(1);
        system.update(1);
        expect(near.usedBy).toEqual([actor, actor]);
        expect(far.usedBy).toEqual([]);
        expect(actor.components.interactor!.target).toBe(near.entity);
    });

    it('leaves alone anything out of reach, or anything at all while it does not want to interact', () => {
        const actor = actorAt(0, 0);
        const outOfReach = thingAt(TILE_SIZE + 1, 0);
        const system = systemWith(actor, outOfReach.entity);
        system.update(1);
        expect(outOfReach.usedBy).toEqual([]);
        expect(actor.components.interactor!.target).toBeNull();

        outOfReach.entity.pos.set(TILE_SIZE / 2 + 5, 0);
        actor.components.interactor!.wantsToInteract = false;
        system.update(1);
        expect(outOfReach.usedBy).toEqual([]);
        expect(actor.components.interactor!.target).toBe(outOfReach.entity);
    });

    it('uses only what the interactor says it uses, even when something else is nearer', () => {
        const actor = actorAt(0, 0, (thing) => thing.type === 'Wanted');
        const unwanted = thingAt(TILE_SIZE / 2 + 5, 0, 'Unwanted');
        const wanted = thingAt(TILE_SIZE / 2 + 10, 0, 'Wanted');
        const system = systemWith(actor, unwanted.entity, wanted.entity);
        system.update(1);
        expect(actor.components.interactor!.target).toBe(unwanted.entity);
        expect(unwanted.usedBy).toEqual([]);
        expect(wanted.usedBy).toEqual([]);

        unwanted.entity.release();
        system.update(1);
        expect(wanted.usedBy).toEqual([actor]);
    });

    it('uses nothing unless told what it uses', () => {
        const actor = new Entity('Actor', new Point(0, 0, 0), new Box(10, 10));
        actor.addComponent(new Interactor());
        actor.build();
        const thing = thingAt(TILE_SIZE / 2 + 5, 0);
        systemWith(actor, thing.entity).update(1);
        expect(thing.usedBy).toEqual([]);
    });
});
