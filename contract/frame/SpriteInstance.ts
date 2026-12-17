/**
 * One thing standing (or lying) in the world this frame, as the renderer draws it: where it is, which
 * picture it wears (a sprite reference, `contract/sprites/`) and how that's drawn. Copied off an
 * entity's material as the frame is built; the fields are the material's, under the same names.
 */
export class SpriteInstance {
    x : number = 0;
    y : number = 0;
    /** A sprite reference; 0 (NO_SPRITE) wears nothing, and only its shadow is drawn. */
    sprite : number = 0;
    shadowRadius : number = 0;
    flipX : boolean = false;
    scaleX : number = 1;
    scaleY : number = 1;
    opacity : number = 1;
    offsetY : number = 0;
    raise : number = 0;
    spin : number = 0;
    tilt : number = 0;
    flash : number = 0;
    blurGhosts : number = 0;
    blurStep : number = 0;
    /** How grey it's drawn, 0 (its own colours) to 1 (all grey). */
    grey : number = 0;
}
