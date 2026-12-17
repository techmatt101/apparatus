import { CameraPose } from './CameraPose';
import { isBoxInView, isInViewAround } from '../math/inView';
import { CHUNK_SIZE } from '../world/constants';

/*
 * What's on screen in a frame, asked of its camera pose by the same sums the simulation's camera asks
 * (`contract/math/inView.ts`), so a painter culls exactly as the rules' camera would.
 */

/** Whether the point (x, y) is in the view, grown by `margin` all round, edges included (`Camera.isInCurrentView`). */
export function isInPoseView(pose : CameraPose, x : number, y : number, margin : number) : boolean {
    return isInViewAround(pose.x, pose.y, pose.screenCentreX, pose.screenCentreY, pose.zoom, x, y, margin);
}

/** Whether the point is in the view, or in the one the camera is on its way to (`Camera.isInCurrentOrUpcomingView`). */
export function isInPoseOrUpcomingView(pose : CameraPose, x : number, y : number, margin : number) : boolean {
    return isInPoseView(pose, x, y, margin)
        || (pose.hasTarget && isInViewAround(pose.targetX, pose.targetY, pose.screenCentreX, pose.screenCentreY, pose.zoom, x, y, margin));
}

/** Whether any of this box is in the view grown by `margin` all round, edges included (`Camera.isBoxInCurrentView`). */
export function isBoxInPoseView(pose : CameraPose, left : number, top : number, right : number, bottom : number, margin : number) : boolean {
    return isBoxInView(pose.left, pose.top, pose.right, pose.bottom, left, top, right, bottom, margin);
}

/** Whether a chunk is in the view: its middle, within half a chunk (`Camera.isChunkInCurrentView`). */
export function isChunkInPoseView(pose : CameraPose, cx : number, cy : number) : boolean {
    const half : number = i32(CHUNK_SIZE / 2);
    return isInViewAround(pose.x, pose.y, pose.screenCentreX, pose.screenCentreY, pose.zoom, cx * CHUNK_SIZE + half, cy * CHUNK_SIZE + half, half);
}
