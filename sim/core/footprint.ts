import { Entity } from './Entity';
import { IVector } from '../../contract/world/IVector';

export function distanceToFootprint(prop : Entity, point : IVector) : number {
    const collision = prop.components.collision;
    const halfWidth = collision === null ? 0 : collision.halfWidth, halfHeight = collision === null ? 0 : collision.halfHeight;
    const dx = Math.max(Math.abs(point.x - prop.pos.x) - halfWidth, 0);
    const dy = Math.max(Math.abs(point.y - prop.pos.y) - halfHeight, 0);
    return Math.hypot(dx, dy);
}

/** Which things will do, for `nearestTo`: a small named class beside its user. */
export interface ThingTest {
    accepts(thing : Entity) : boolean;
}

/**
 * The nearest active thing within `reach` of `pos` (reach itself counts), measured to its footprint
 * unless told otherwise, and only among those `accept` lets through if it's given; null if none is.
 * Of two just as near, the later one wins.
 */
export function nearestTo(things : readonly Entity[], pos : IVector, reach : number, accept : ThingTest | null = null,
    measure : (thing : Entity, point : IVector) => number = distanceToFootprint) : Entity | null {
    let nearest : Entity | null = null;
    let nearestDistance = reach;
    for (let i = 0; i < things.length; i++) {
        const thing = things[i];
        if (!thing.active || (accept !== null && !accept.accepts(thing))) continue;
        const distance = measure(thing, pos);
        if (!(distance <= nearestDistance)) continue;
        nearest = thing;
        nearestDistance = distance;
    }
    return nearest;
}
