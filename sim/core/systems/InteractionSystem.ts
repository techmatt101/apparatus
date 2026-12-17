import { Entity, isOn } from '../Entity';
import { ISystem } from './ISystem';
import { distanceToBox } from '../../geometry/overlap';

/**
 * Every frame, each interactor's target is the nearest interactable in its reach (to the edge of its box,
 * reach included, the later of two as near winning), and an interactor that wants to interact uses its
 * target if it's one it uses (`Interactor.uses`).
 */
export class InteractionSystem implements ISystem<Entity> {
    private interactors : Entity[] = [];
    private interactables : Entity[] = [];

    add(entity : Entity) : void {
        if (entity.components.interactor !== null) {
            this.interactors.push(entity);
        }
        if (entity.components.interactable !== null) {
            this.interactables.push(entity);
        }
    }

    update(dt : number) : void {
        const interactors = this.interactors;
        for (let i = 0; i < interactors.length; i++) {
            const actor = interactors[i];
            if (!isOn(actor, actor.components.interactor)) continue;

            const interactor = actor.components.interactor!;
            const target = this.nearestInReach(actor, interactor.reach);
            interactor.target = target;
            if (interactor.wantsToInteract && target !== null && interactor.uses(target)) {
                target.components.interactable!.used.emit(actor);
            }
        }
    }

    private nearestInReach(actor : Entity, reach : number) : Entity | null {
        const interactables = this.interactables;
        let nearest : Entity | null = null;
        let nearestDistance = reach;
        for (let i = 0; i < interactables.length; i++) {
            const candidate = interactables[i];
            if (!isOn(candidate, candidate.components.interactable)) continue;
            const distance = distanceToBox(candidate.geometry, actor.pos);
            if (distance <= nearestDistance) {
                nearestDistance = distance;
                nearest = candidate;
            }
        }
        return nearest;
    }
}
