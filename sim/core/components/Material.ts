import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { ZIndexLayer } from '../level/ZIndexLayer';

export class Material extends Component {
    /**
     * What it wears: a sprite reference (`contract/sprites/`), a plain number the client turns into the
     * picture to draw. 0 (NO_SPRITE) wears nothing, and isn't drawn.
     */
    sprite : number = 0;
    zIndex : ZIndexLayer = ZIndexLayer.FOREGROUND;
    opacity : number = 1;
    flipX : boolean = false;
    offsetY : number = 0;
    raise : number = 0;
    spin : number = 0;
    tilt : number = 0;
    flash : number = 0;
    blurGhosts : number = 0;
    blurStep : number = 0;
    scaleX : number = 1;
    scaleY : number = 1;
    shadowRadius : number = 0;
    /** How grey it's drawn, 0 (its own colours) to 1 (all grey): the GPU greys it by client/render/sleepyGrey.ts. */
    grey : number = 0;

    constructor() {
        super();
        // Off until its entity is built (Entity.build).
        this.active = false;
    }

    setSprite(sprite : number) : void {
        this.sprite = sprite;
    }

    build(components : ComponentDirectory) : void {
        components.material = this;
    }
}
