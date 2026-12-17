/**
 * One drawing a feature asks for (`Feature.draws`): which painter (a DrawingId) at which layer, in the
 * world (a WorldLayer) or on the screen over it (a ScreenLayer). Within a layer, drawings come in the
 * features' order and then each feature's own: list a feature's in the order they're painted.
 */
export class DrawSlot {
    /** On the screen, over the world (a ScreenLayer), or in it (a WorldLayer). */
    onScreen : boolean = false;
    layer : number = 0;
    /** A DrawingId. */
    drawing : number = 0;
}

/** A drawing in the world, at a WorldLayer. */
export function inWorld(layer : number, drawing : number) : DrawSlot {
    const slot = new DrawSlot();
    slot.layer = layer;
    slot.drawing = drawing;
    return slot;
}

/** A drawing on the screen over the world, at a ScreenLayer. */
export function onScreen(layer : number, drawing : number) : DrawSlot {
    const slot = inWorld(layer, drawing);
    slot.onScreen = true;
    return slot;
}
