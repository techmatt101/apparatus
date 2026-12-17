import type { ChunkBitmaps } from './ChunkBitmaps';
import { CHUNK_SIZE, chunkKey } from '../../contract/world/constants';
import type { FrameCore } from '../../contract/frame/FrameCore';
import { isChunkInPoseView } from '../../contract/frame/inView';

/** What the camera's view is waiting for: chunks it touches that aren't loaded yet, and loaded ones whose floor hasn't come. */
export class FloorInView {
    unloaded = 0;
    unpictured = 0;

    /** Every chunk the view touches is loaded and has its floor picture. */
    get isReady() : boolean {
        return this.unloaded === 0 && this.unpictured === 0;
    }
}

/**
 * Counts what the camera's view in `frame` is waiting for (into `into`): each chunk it touches (as the floor draws them,
 * `isChunkInPoseView`) that isn't loaded, and each loaded one that has a picture to come and hasn't got it yet. A
 * loaded chunk with no look is never pictured, so it waits for nothing; nor does a level with no chunks at all.
 * A level that isn't streamed (`isStreamed` false: its host has no `aheadSetup`, as in the fight, the party and the
 * one-chunk levels) has every chunk it will ever have loaded from the start, so a chunk in view that isn't loaded
 * doesn't exist and isn't waited for.
 */
export function floorInView(frame : FrameCore, bitmaps : ChunkBitmaps<unknown>, into : FloorInView, isStreamed = true) : FloorInView {
    into.unloaded = 0;
    into.unpictured = 0;
    const loaded = frame.chunks;
    if (loaded.count === 0) return into;
    const isLoaded = new Set<string>();
    for (let i = 0; i < loaded.count; i++) isLoaded.add(chunkKey(loaded.cx[i], loaded.cy[i]));
    const pose = frame.camera;
    const left = Math.floor(pose.left / CHUNK_SIZE) - 1, right = Math.floor(pose.right / CHUNK_SIZE) + 1;
    const top = Math.floor(pose.top / CHUNK_SIZE) - 1, bottom = Math.floor(pose.bottom / CHUNK_SIZE) + 1;
    for (let cy = top; cy <= bottom; cy++) {
        for (let cx = left; cx <= right; cx++) {
            if (!isChunkInPoseView(pose, cx, cy)) continue;
            const key = chunkKey(cx, cy);
            if (!isLoaded.has(key)) {
                if (isStreamed) into.unloaded++;
                continue;
            }
            if (bitmaps.at(key) !== undefined && !bitmaps.isPictured(key)) into.unpictured++;
        }
    }
    return into;
}
