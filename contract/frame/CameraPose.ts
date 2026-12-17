/**
 * Where the camera is this frame, copied off the simulation's `Camera` as the frame is built: all the
 * client needs to place the world on screen and to tell what's in view (`contract/frame/inView.ts`).
 */
export class CameraPose {
    /** What it looks at: the middle of the view, in world units (`Camera.pos`). */
    x : number = 0;
    y : number = 0;
    /** The screen's middle, in screen pixels: half the view, seen at `zoom`. */
    screenCentreX : number = 0;
    screenCentreY : number = 0;
    zoom : number = 1;
    /** How big the screen's UI is drawn, in css pixels per UI pixel (`Camera.uiScale`). */
    uiScale : number = 1;
    /** The view's edges, in world units (`Camera.view`). */
    left : number = 0;
    top : number = 0;
    right : number = 0;
    bottom : number = 0;
    /** What it's following, if anything: where the view is on its way to. */
    hasTarget : boolean = false;
    targetX : number = 0;
    targetY : number = 0;
}
