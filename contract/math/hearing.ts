import { ViewBounds } from './inView';
import { IVector } from '../world/IVector';
import { TILE_SIZE } from '../world/constants';

/** Things this close past the edge of the screen (in world pixels) still count as on screen. */
export const HEARING_MARGIN : number = TILE_SIZE;
/** How far past the screen's edge a sound carries, as a fraction of the screen's width. */
const CARRY = 0.5;

/**
 * How loud something happening at `point` is to the player, from 0 (silent) to 1 (full volume),
 * given the part of the world on screen. On screen it's full volume; off screen it fades with
 * the distance past the edge, and is silent from about half a screen's width beyond it.
 *
 * @param reach For a sound meant to be heard from out of sight (a hidden friend calling): it
 * carries at least this far past the edge (in world pixels) before it's silent, fading over that
 * longer way. Half a screen is next to nothing on a narrow phone. Left out, or shorter than half a
 * screen, it makes no difference.
 */
export function audibility(point : IVector, view : ViewBounds, reach : number = 0) : number {
    const dx = Math.max(Math.max(view.left - point.x, point.x - view.right), 0);
    const dy = Math.max(Math.max(view.top - point.y, point.y - view.bottom), 0);
    const beyond = Math.hypot(dx, dy) - HEARING_MARGIN;
    if (beyond <= 0) return 1;
    const carry = Math.max((view.right - view.left) * CARRY, reach);
    if (beyond >= carry) return 0;
    const fade = 1 - beyond / carry;
    return fade * fade;
}
