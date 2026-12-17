/*
 * Whether something is on screen, as pure arithmetic on the numbers that say where the view is: the
 * simulation's camera asks these (`sim/engine/view/Camera.ts`), and so does the client, from the pose
 * the frame copies off the camera (`contract/frame/CameraPose.ts`), so both cull by the very same sums.
 * They know nothing of any game, which is why they sit with the contract's maths.
 */

/**
 * Whether the point (x, y) is in the view centred on (centreX, centreY), grown by `margin` all round,
 * edges included: the screen's middle (`screenCentreX`, `screenCentreY`, in screen pixels) is half the
 * view, seen at `zoom`.
 */
export function isInViewAround(centreX : number, centreY : number, screenCentreX : number, screenCentreY : number, zoom : number,
    x : number, y : number, margin : number) : boolean {
    const halfWidth = screenCentreX / zoom + margin;
    const halfHeight = screenCentreY / zoom + margin;
    return Math.abs(x - centreX) <= halfWidth && Math.abs(y - centreY) <= halfHeight;
}

/**
 * Whether any of the box from (left, top) to (right, bottom) is in the view from (viewLeft, viewTop)
 * to (viewRight, viewBottom) grown by `margin` all round, edges included: a point is a box with no size.
 */
export function isBoxInView(viewLeft : number, viewTop : number, viewRight : number, viewBottom : number,
    left : number, top : number, right : number, bottom : number, margin : number) : boolean {
    return right >= viewLeft - margin && left <= viewRight + margin && bottom >= viewTop - margin && top <= viewBottom + margin;
}

export class ViewBounds {
    left! : number;
    top! : number;
    right! : number;
    bottom! : number;
}
