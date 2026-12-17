import { Entity } from '../Entity';
import { ISystem } from './ISystem';
import { StableSorter } from '../../util/sortStably';

/** Lowest layer first, and within a layer the higher up the screen first, so what's nearer stands in front. */
function drawOrder(a : Entity, b : Entity) : i32 {
    const aLayer = a.components.material!.zIndex, bLayer = b.components.material!.zIndex;
    if (aLayer !== bLayer) return aLayer < bLayer ? -1 : 1;
    return a.pos.y < b.pos.y ? -1 : a.pos.y > b.pos.y ? 1 : 0;
}

/**
 * Keeps every entity that wears something (has a material) in the order it's drawn, sorted once a step
 * where the step's systems run: the frame is built from `entities` as the step left them (see
 * `FrameBuilder`), sorted or not (something added since, a layer changed after, nothing sorted while
 * paused). A world that is never drawn (a server) can leave it out.
 */
export class DrawOrderSystem implements ISystem<Entity> {
    /** Every entity with a material, in the order added and as last sorted. */
    readonly entities : Entity[] = [];
    /** Sorts them every step with the one list kept for the merge, not a new one each time. */
    private readonly sorter : StableSorter<Entity> = new StableSorter<Entity>();

    add(entity : Entity) : void {
        if (entity.components.material !== null) this.entities.push(entity);
    }

    update(dt : number) : void {
        this.sorter.sort(this.entities, drawOrder);
    }
}
