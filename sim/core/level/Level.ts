import { Entity } from '../Entity';
import { Systems } from '../Systems';

export class Level {
    private entities : Entity[] = [];
    private systems : Systems<Entity>;


    constructor(systems : Systems<Entity>) {
        this.systems = systems;
    }

    getEntities() : Entity[] {
        return this.entities;
    }

    addEntity(entity : Entity) : void {
        this.entities.push(entity);
        this.systems.add(entity);
    }

    addEntities(entities : Entity[]) : void {
        for (let i = 0; i < entities.length; i++) {
            this.addEntity(entities[i]);
        }
    }
}
