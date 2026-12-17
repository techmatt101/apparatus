import { Vector } from '../geometry/Vector';

/** Anything with a place in the world, as whatever follows or watches it needs: an entity, or a stand-in for one in a test. */
export interface Positioned {
    pos : Vector;
}
