/** Where a music track loops, in seconds into its file: it plays from the top once, then repeats from `start` to `end`. */
export interface MusicLoop {
    start : number;
    end : number;
}

/**
 * Where a track loops, kept inside its file: a file shorter than its loop's end loops to its own
 * end, and one too short to reach the loop's start at all loops the whole thing.
 */
export function loopWithin(loop : MusicLoop, duration : number) : MusicLoop {
    const end = Math.min(loop.end, duration);
    return { start: loop.start < end ? loop.start : 0, end };
}
