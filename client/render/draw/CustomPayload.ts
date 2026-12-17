/**
 * What a custom step (`DrawList.custom`) carries: whatever the module that plays it needs this frame (its lights, its
 * buffers), kept by the list as it is, and a line saying what it is for a frame's log (`drawLog`), so a test can pin a
 * frame that has one. The executor hands it back to the module's pass (`CustomPass.encode`) untouched.
 */
export interface CustomPayload {
    /** One line saying what this step draws, the same for the same frame: what a draw log pins. Read as the step is recorded (`DrawList.custom`). */
    logLine() : string;
}
