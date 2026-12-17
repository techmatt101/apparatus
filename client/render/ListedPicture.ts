import type { Blend } from './draw/Blend';
import type { DrawList } from './draw/DrawList';

/**
 * A picture the draw list can draw as the several pictures and shapes it is made of, in place of its texture's
 * one canvas: for something big that changes every frame (the cake monster's rig), whose canvas would otherwise be
 * painted over and copied to the GPU each frame. A texture that has one says so (`Texture.listed`), and the renderer
 * stands it with this.
 */
export interface ListedPicture {
    /**
     * Draws whatever it needs drawn before it can be stood this frame (a small target of its own, its pictures
     * within it): called once a frame before any `stand`, outside a target and with nothing pushed.
     */
    prepare(list : DrawList) : void;

    /**
     * Draws it as `list.stood(texture, x, footLine, angle, pivot, scaleX, scaleY)` draws its texture (the sums of
     * `standing.ts`), each of its commands faded by `alpha`, greyed by `grey` (0 its own colours to 1 all grey) and
     * blended by `blend`: what the renderer gives a stood sprite for its body, its blur ghosts and its flash.
     */
    stand(list : DrawList, x : number, footLine : number, angle : number, pivot : number, scaleX : number, scaleY : number, alpha : number, grey : number, blend : Blend) : void;
}
