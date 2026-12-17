import { Entity, isOn } from '../Entity';
import { ISystem } from './ISystem';

const THINKS_PER_FRAME : number = 8;

export class AISystem implements ISystem<Entity> {
    private entities : Entity[] = [];
    private nextIndex : i32 = 0;

    add(entity : Entity) : void {
        if (entity.components.ai !== null) {
            this.entities.push(entity);
        }
    }

    update(dt : number) : void {
        const entities = this.entities;
        let thinks : number = 0;
        for (let visited = 0; visited < entities.length && thinks < THINKS_PER_FRAME; visited++) {
            const entity = entities[this.nextIndex];
            this.nextIndex = (this.nextIndex + 1) % entities.length;
            if (isOn(entity, entity.components.ai)) {
                entity.components.ai!.getAI().think();
                thinks++;
            }
        }
    }
}
