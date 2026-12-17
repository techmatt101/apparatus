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
    private readonly byLayerAsAdded : boolean;

    /**
     * `byLayerAsAdded`: kept in layer order as each entity is added, the ones added first first within a
     * layer, and never sorted again (a layer changed after adding is not followed). Off by default: sorted
     * every step by layer and then by height on the screen.
     */
    constructor(byLayerAsAdded : boolean = false) {
        this.byLayerAsAdded = byLayerAsAdded;
    }

    add(entity : Entity) : void {
        const material = entity.components.material;
        if (material === null) return;
        const entities = this.entities;
        entities.push(entity);
        if (!this.byLayerAsAdded) return;
        const layer = material.zIndex;
        let at = entities.length - 1;
        while (at > 0 && entities[at - 1].components.material!.zIndex > layer) {
            entities[at] = entities[at - 1];
            at--;
        }
        entities[at] = entity;
    }

    update(dt : number) : void {
        if (!this.byLayerAsAdded) this.sorter.sort(this.entities, drawOrder);
    }
}
