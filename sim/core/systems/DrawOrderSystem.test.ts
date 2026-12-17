import { describe, expect, it } from 'vitest';
import { DrawOrderSystem } from './DrawOrderSystem';
import { Material } from '../components/Material';
import { Entity } from '../Entity';
import { Box } from '../../geometry/Box';
import { Point } from '../../geometry/Point';
import { ZIndexLayer } from '../level/ZIndexLayer';

const THING = 'thing';

function wearing(layer : ZIndexLayer, y : number) : Entity {
    const entity = new Entity(THING, new Point(0, y, 0), new Box(1, 1));
    entity.addComponent(new Material()).zIndex = layer;
    entity.build();
    return entity;
}

function order(system : DrawOrderSystem, all : Entity[]) : number[] {
    const out : number[] = [];
    for (let i = 0; i < system.entities.length; i++) out.push(all.indexOf(system.entities[i]));
    return out;
}

describe('DrawOrderSystem', () => {
    const all = [wearing(ZIndexLayer.FOREGROUND, 5), wearing(ZIndexLayer.BACKGROUND, 9), wearing(ZIndexLayer.FOREGROUND, 1), wearing(ZIndexLayer.BACKGROUND, 2)];

    it('sorts every step by layer and then by height on the screen', () => {
        const system = new DrawOrderSystem();
        for (let i = 0; i < all.length; i++) system.add(all[i]);
        expect(order(system, all)).toEqual([0, 1, 2, 3]);
        system.update(1);
        expect(order(system, all)).toEqual([3, 1, 2, 0]);
    });

    it('keeps layer order as added, first added first within a layer, when told to', () => {
        const system = new DrawOrderSystem(true);
        for (let i = 0; i < all.length; i++) system.add(all[i]);
        expect(order(system, all)).toEqual([1, 3, 0, 2]);
        system.update(1);
        expect(order(system, all)).toEqual([1, 3, 0, 2]);
    });

    it('leaves out what wears nothing', () => {
        const system = new DrawOrderSystem(true);
        system.add(new Entity(THING, new Point(0, 0, 0), new Box(1, 1)));
        expect(system.entities.length).toBe(0);
    });
});
