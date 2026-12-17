/** A mind: `think` now and then (see AISystem) to decide what to do, `update` every frame to do it. */
export interface IAI {
    think() : void;
    update(dt : number) : void;
    reset() : void;
}
