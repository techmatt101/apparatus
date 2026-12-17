/**
 * The chunks of the world loaded this frame, in the order the simulation keeps them (the order their pictures
 * are drawn in): each one's place, cx and cy. The first `count` of each list are this frame's.
 */
export class LoadedChunks {
    count : number = 0;
    cx : number[] = [];
    cy : number[] = [];
}
