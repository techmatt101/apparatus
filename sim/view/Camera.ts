import { IVector } from '../../contract/world/IVector';
import { Vector } from '../geometry/Vector';
import { IUpdate } from '../core/IUpdate';
import { CHUNK_SIZE } from '../../contract/world/constants';
import { isBoxInView, isInViewAround, ViewBounds } from '../../contract/math/inView';

/** How far the view follows its target in one 60 Hz step: this times the distance cubed, never past it. */
const FOLLOW_EASING = 0.00001;
/** The follow's reference steps in a tenth of a second (game time): one per frame at 60 Hz. */
const FOLLOW_STEPS_PER_TICK : number = 6;
/** How fast the view pulls back for a lookout (or comes back in), as a share of the zoom per tick. */
const WIDEN_SPEED = 0.04;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM : number = 2;
const HALF_CHUNK = i32(CHUNK_SIZE / 2);

/** How far to move towards something this far away in a share of one 60 Hz step: never past it. */
function easeTowards(distance : number, share : number) : number {
    const step = distance * distance * distance * FOLLOW_EASING * share;
    return Math.abs(step) > Math.abs(distance) ? distance : step;
}

export class Camera implements IUpdate {
    pos : Vector;
    zoom : number = 1;
    /**
     * How big the screen's UI is drawn, in css pixels per UI pixel: set with the zoom when the screen
     * changes size, and unmoved by a lookout pulling the view back. 1 on a phone.
     */
    uiScale : number = 1;
    target : Vector | null = null;
    readonly screenCentre : Vector;
    readonly halfView : Vector;
    readonly view : ViewBounds = { left: 0, top: 0, right: 0, bottom: 0 };
    /**
     * Follows its target one whole 60 Hz step each `update`, whatever `dt` is, for a game whose view has
     * always moved once a frame. Off by default: the follow keeps the same pace at any frame rate.
     */
    followsOncePerUpdate : boolean = false;
    /** How far the view is pulled back: 1 not at all, lower sees more. It eases towards #widenTarget. */
    private widenValue : number = 1;
    private widenTarget : number = 1;

    constructor(screenCentre : IVector) {
        this.screenCentre = new Vector(screenCentre.x, screenCentre.y);
        this.pos = new Vector(screenCentre.x, screenCentre.y);
        this.halfView = new Vector(screenCentre.x, screenCentre.y);
        this.updateView();
    }

    resize(screenCentre : IVector, zoom : number) : void {
        this.screenCentre.set(screenCentre.x, screenCentre.y);
        this.zoom = zoom * this.widenValue;
        this.updateView();
    }

    /** Pulls the view back to see more (a factor below 1, like a lookout's view), or back in to normal (1). Eases there. */
    widen(factor : number) : void {
        this.widenTarget = factor;
    }

    /**
     * Pulls the view back just far enough that at least this far either side of the middle (world
     * pixels) fits on screen, or stays at normal if it already does: it never zooms in past normal.
     * Cheap, so it can be asked every frame, which keeps it right through a window resize. Back to
     * normal with `widen(1)`.
     */
    widenToShow(halfWidth : number, halfHeight : number) : void {
        const normalZoom = this.zoom / this.widenValue;
        const fitsWide = this.screenCentre.x / (normalZoom * halfWidth);
        const fitsTall = this.screenCentre.y / (normalZoom * halfHeight);
        this.widenTarget = Math.min(Math.min(1, fitsWide), fitsTall);
    }

    /** How far the view has been asked to pull back (1 when it hasn't). */
    get widening() : number {
        return this.widenTarget;
    }

    setTarget(targetPos : Vector) : void {
        this.target = targetPos;
    }

    jumpToTarget() : void {
        const target = this.target;
        if (target === null) return;
        this.pos.copy(target);
        this.updateView();
    }

    isInCurrentView(point : IVector, margin : number = 0) : boolean {
        return this.isInViewAround(this.pos, point.x, point.y, margin);
    }

    isInCurrentOrUpcomingView(point : IVector, margin : number = 0) : boolean {
        const target = this.target;
        return this.isInCurrentView(point, margin)
            || (target !== null && this.isInViewAround(target, point.x, point.y, margin));
    }

    /**
     * Whether any of this box (world units) is in `view` grown by `margin` all round, edges included:
     * a point is a box with no size. Measured off `view` as it was last worked out, where
     * `isInCurrentView` measures off the camera's position.
     */
    isBoxInCurrentView(left : number, top : number, right : number, bottom : number, margin : number = 0) : boolean {
        const view = this.view;
        return isBoxInView(view.left, view.top, view.right, view.bottom, left, top, right, bottom, margin);
    }

    /** Whether any of the chunk at (cx, cy) is on screen, edges included: its middle in view by half a chunk, as `isInCurrentView` measures. */
    isChunkInCurrentView(cx : number, cy : number) : boolean {
        return this.isInViewAround(this.pos, cx * CHUNK_SIZE + HALF_CHUNK, cy * CHUNK_SIZE + HALF_CHUNK, HALF_CHUNK);
    }

    screenToWorld(screen : IVector, out : Vector) : Vector {
        out.x = this.view.left + screen.x / this.zoom;
        out.y = this.view.top + screen.y / this.zoom;
        return out;
    }

    zoomBy(amount : number) : void {
        this.zoom = Math.min(Math.max(this.zoom + amount, MIN_ZOOM), MAX_ZOOM);
        this.updateView();
    }

    update(dt : number) : void {
        if (this.widenValue !== this.widenTarget) {
            const step = WIDEN_SPEED * dt;
            const gap = this.widenTarget - this.widenValue;
            const widen = Math.abs(gap) <= step ? this.widenTarget : this.widenValue + Math.sign(gap) * step;
            this.zoom *= widen / this.widenValue;
            this.widenValue = widen;
        }
        const target = this.target;
        if (target !== null && this.followsOncePerUpdate) {
            this.follow(target, 1);
        } else if (target !== null) {
            // In 60 Hz steps, so it follows at the same pace whatever the frame rate: a 60 Hz frame is one
            // whole step, a 30 Hz frame two, a 120 Hz frame half of one.
            const steps = dt * FOLLOW_STEPS_PER_TICK;
            const wholeSteps = Math.floor(steps);
            for (let i = 0; i < wholeSteps; i++) this.follow(target, 1);
            const rest = steps - wholeSteps;
            if (rest > 0) this.follow(target, rest);
        }
        this.updateView();
    }

    private follow(target : IVector, share : number) : void {
        this.pos.x += easeTowards(target.x - this.pos.x, share);
        this.pos.y += easeTowards(target.y - this.pos.y, share);
    }

    private isInViewAround(centre : IVector, x : number, y : number, margin : number) : boolean {
        return isInViewAround(centre.x, centre.y, this.screenCentre.x, this.screenCentre.y, this.zoom, x, y, margin);
    }

    private updateView() : void {
        this.halfView.copy(this.screenCentre).scale(1 / this.zoom);
        this.view.left = this.pos.x - this.halfView.x;
        this.view.top = this.pos.y - this.halfView.y;
        this.view.right = this.pos.x + this.halfView.x;
        this.view.bottom = this.pos.y + this.halfView.y;
    }
}
