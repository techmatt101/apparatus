import type { Blend } from '../draw/Blend';

/*
 * A look a module adds to the executor for the sprites drawn with it (`SpriteEdit.look`): pipelines of its own in place of the
 * executor's sprite pipeline, reading the same instances (32 floats each, `InstanceAt`: its corners, the matrix to clip space,
 * its part of the picture, tint, alpha, and the cosine and sine of its turn, whether it has a plane) and the same bind groups 0 to 2 (the executor's
 * look and sampler, the picture and its companion plane, the mask), and whatever it binds itself from group 3 on (its lights).
 * Drawn as the executor draws a sprite: a triangle strip of four corners an instance.
 */

/** What a look's pipelines are made to fit: the executor's bind group layouts and its instances' vertex buffer. */
export interface LookLayouts {
    /** Group 0: the executor's look uniform and its smooth sampler. */
    readonly shared : GPUBindGroupLayout;
    /** Group 1: the picture (a texture array) at binding 0, and its companion plane at binding 1 (flat for a picture with none). */
    readonly picture : GPUBindGroupLayout;
    /** Group 2: the mask. */
    readonly mask : GPUBindGroupLayout;
    /** The instances, as the executor's sprite pipeline reads them: eight `vec4f`s at locations 0 to 7. */
    readonly instances : readonly GPUVertexBufferLayout[];
}

/** A module's look: see the top of this file. */
export interface SpriteLook {
    /** Makes what it keeps on a device: when it's added, and again on each new device after a loss. */
    setup(device : GPUDevice, layouts : LookLayouts) : void;
    /** Its pipeline for a blend, onto pixels of `format`, with a stencil attachment or not (made once each and kept, as it likes). */
    pipeline(blend : Blend, format : GPUTextureFormat, stencil : boolean) : GPURenderPipeline;
    /** Binds its own groups (3 on) for a batch it draws: called before each. */
    bind(pass : GPURenderPassEncoder) : void;
}
