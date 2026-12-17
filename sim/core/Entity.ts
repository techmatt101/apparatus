import { Component } from './components/Component';
import { ComponentDirectory } from './components/ComponentDirectory';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { IUpdate } from './IUpdate';
import { Positioned } from './Positioned';
import { markReleased, Poolable } from '../util/Pool';
import { DebugShapeList } from '../../contract/frame/DebugShapeList';

let nextEntityId : number = 1;

/**
 * Starts the ids from 1 again. For tests only (the game never calls it): an id sets the phase of some
 * animations, so a test that hashes what is painted restarts them before each world it builds, to paint
 * the same whatever ran before it.
 */
export function restartEntityIds() : void {
    nextEntityId = 1;
}

export class Entity extends Poolable implements IUpdate, Positioned {
    id : number = nextEntityId++;
    type : string;
    /** What it is, as a number of the game's own (an enum of its kinds): beside `type`, for a game that tells its kinds apart by number. 0 if not said. */
    kind : i32 = 0;
    pos : Point;
    geometry : Box;
    /** Its components by kind, each null if it has none: `entity.components.movement`. */
    readonly components : ComponentDirectory = new ComponentDirectory();
    active : boolean = true;

    private componentList : Component[] = [];

    constructor(type : string, pos : Point, geometry : Box, kind : i32 = 0) {
        super();
        this.type = type;
        this.kind = kind;
        this.geometry = geometry;
        this.pos = pos;
        geometry.pos = pos;
    }

    addComponent<T extends Component>(component : T) : T {
        this.componentList.push(component);
        component.build(this.components);
        return component;
    }

    build() : void {
        const componentList = this.componentList;
        for (let i = 0; i < componentList.length; i++) {
            componentList[i].active = true;
            componentList[i].build(this.components);
        }
    }

    /** Takes it out of the world and hands it back to its pool, to be acquired (and reset) again. */
    release() : void {
        this.active = false;
        markReleased(this);
    }

    reset() : void {
        this.active = true;
        const componentList = this.componentList;
        for (let i = 0; i < componentList.length; i++) {
            componentList[i].reset();
        }
    }

    /** Has each of its active components say what the debug view shows of it (Component.drawDebug). Nothing while it's inactive. */
    drawDebug(debug : DebugShapeList) : void {
        if (!this.active) return;
        const componentList = this.componentList;
        for (let i = 0; i < componentList.length; i++) {
            if (componentList[i].active) componentList[i].drawDebug(debug);
        }
    }

    update(dt : number) : void {
        if (this.active) {
            const componentList = this.componentList;
            for (let i = 0; i < componentList.length; i++) {
                if (componentList[i].active) {
                    componentList[i].update(dt);
                }
            }
        }
    }
}

/** The entity is active and has this component, active (ZombieShootdown's `isOn`). Use `!` on the component only after this. */
export function isOn(entity : Entity, component : Component | null) : boolean {
    return entity.active && component !== null && component.active;
}
