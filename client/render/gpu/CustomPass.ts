import type { CustomPayload } from '../draw/CustomPayload';
import type { Picture } from '../draw/DrawList';
import type { GpuFrameCounts } from './GpuExecutor';
import { PictureSpot } from './Batcher';
import type { LookLayouts } from './SpriteLook';

/*
 * A step of the frame a module draws itself, with WebGPU as it likes: a draw list's `custom(kind, payload)`, played by what
 * the executor was extended with for that kind (`GpuExecutor.extend`). Its passes are recorded on the frame's own encoder in
 * the step's place: before the frame's next pass of batches, after its last. So a step said before anything else can draw
 * into targets of its own for what's drawn after it to read (a light map, before the sprites lit by it), and one said later
 * can draw onto the frame so far with any blend it likes (a composite), by beginning a pass of its own on `frameView` that
 * loads what's there.
 */

/** A module's step: see the top of this file. */
export interface CustomPass {
    /**
     * Makes what it keeps on a device (pipelines, buffers, textures of its own): called when the executor is extended with it, and
     * again with each new device after one is lost, when everything made on the old one is gone. `layouts` are the executor's
     * bind group layouts (`SpriteLook.ts`): a pipeline that binds what `CustomContext.pictureGroup` gives uses `layouts.picture`.
     */
    setup(device : GPUDevice, format : GPUTextureFormat, layouts : LookLayouts) : void;
    /** Records the step on the frame's encoder. Called in the step's place, once a frame for each step said. */
    encode(encoder : GPUCommandEncoder, context : CustomContext) : void;
}

/** What a step is told as it's recorded. One per executor, filled afresh for each step. */
export class CustomContext {
    device! : GPUDevice;
    /** The frame's colour format: what a pipeline that draws onto the frame must draw in. */
    format! : GPUTextureFormat;
    /** What the step was said with. */
    payload! : CustomPayload;
    /** The frame so far: what the frame's next pass draws onto (the canvas's texture, or the frame's own when a backdrop reads it later). */
    frameView! : GPUTextureView;
    /** The frame's size in its own pixels. */
    width = 0;
    height = 0;
    /** The space the step was said in: the matrix from its units to the frame's pixels (a, b, c, d, e, f, as a canvas's). */
    readonly space = new Float64Array(6);
    /** The frame's counts, for the step to add its draw calls and passes to. */
    counts! : GpuFrameCounts;
    /** Finds where a picture is on the GPU (its texture's binding, layer and part), copying it there first if it must: false for one not ready. */
    find! : (picture : Picture, spot : PictureSpot) => boolean;
    /** The bind group that binds what `find` gave as a picture (group 1 of the executor's own pipelines). */
    pictureGroup! : (spot : PictureSpot) => GPUBindGroup;
}

export { PictureSpot };
