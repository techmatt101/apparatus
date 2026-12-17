import { ISystem } from './systems/ISystem';

export class Systems<T> {
    private systems : ISystem<T>[] = [];


    schedule(system : ISystem<T>) : void {
        this.systems.push(system);
    }

    add(object : T) : void {
        const systems = this.systems;
        for (let i = 0; i < systems.length; i++) {
            systems[i].add(object);
        }
    }

    update(dt : number) : void {
        const systems = this.systems;
        for (let i = 0; i < systems.length; i++) {
            systems[i].update(dt);
        }
    }
}
