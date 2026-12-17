import { Entity } from '../Entity';
import { ISystem } from './ISystem';

export class LogicSystem implements ISystem<Entity> {
    private entities : Entity[] = [];


    add(entity : Entity) : void {
        this.entities.push(entity);
    }

    update(dt : number) : void {
        const entities = this.entities;
        for (let i = 0; i < entities.length; i++) {
            entities[i].update(dt);
        }
    }
}
