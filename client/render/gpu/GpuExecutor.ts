import { TextureUse, BufferUse, ShaderStage } from './gpuFlags';
import { type GreyLook, greyUniform } from './GreyLook';
import type { PlaneSource, Texture } from '../Texture';
import { PAINTED_HERE, type PictureGate } from '../PictureGate';
import type { SheetPicture } from '../SheetPicture';
import { DataPicture } from '../draw/DataPicture';
import { TransientTexture } from '../TransientTexture';
import { AtlasBudgets } from './AtlasBudgets';
import type { DrawExecutor } from '../draw/DrawExecutor';
import { HeldPicture, type HeldInParts, type HeldSource } from '../draw/HeldPicture';
import type { DrawList, Picture } from '../draw/DrawList';
import { DrawTarget, TargetFormat } from '../draw/DrawTarget';
import { Batcher, FrameSource, INSTANCE_FLOATS, LINE_FLOATS, LineAt, Pipeline, type PictureFinder, type PictureSpot, VERTEX_FLOATS, VertexAt } from './Batcher';
import type { GpuDevice } from './GpuDevice';
import { DataTexture, DataTextures } from './DataTextures';
import { OwnTexture, OwnTextures } from './OwnTextures';
import { CopiesInFlight } from './CopiesInFlight';
import { SpriteAtlas, WhenFull } from './SpriteAtlas';
import { CustomContext, type CustomPass } from './CustomPass';
import type { LookLayouts, SpriteLook } from './SpriteLook';
import { Blend } from '../draw/Blend';
import { QUAD_SHADER as quadShader } from './shaders/quad.wgsl';
import { MESH_SHADER as meshShader } from './shaders/mesh.wgsl';

/*
 * Plays a draw list on the GPU: the Batcher turns it into instances, vertices, passes and batches;
 * this uploads them and records a render pass for each pass and a draw for each batch. Sprites' pictures
 * come from the atlas (or a texture of their own, if big): a described texture's from the sheets the paint worker
 * painted, copied in as each sheet comes (`takeSheet`) and found by its key, and drawn only once its gate says it's
 * ready (a picture that isn't is left out and counted, `GpuFrameCounts.skipped`); a texture with a canvas of its own
 * (words, glyphs, a level's own shapes) copied in as it's first drawn.
 */

/** What one frame took, for the hitch readout. */
export class GpuFrameCounts {
    drawCalls = 0;
    passes = 0;
    instances = 0;
    vertices = 0;
    /** Line vertices (ribbons' and strips'), each 24 bytes to a mesh vertex's 64. */
    lineVertices = 0;
    /** Instances, vertices and pictures copied to the GPU this frame. */
    bytesUploaded = 0;
    atlasPages = 0;
    /** Sprites in the atlas and the bytes of their slots; slots left behind by one repainted at another size, and pages emptied for new ones, all told. */
    atlasPictures = 0;
    atlasUsedBytes = 0;
    atlasLeftBehind = 0;
    atlasPagesEmptied = 0;
    /** Pages of the transient pictures' atlas (words), and how many times it has started again full. */
    transientPages = 0;
    transientRestarts = 0;
    ownTextures = 0;
    ownTextureBytes = 0;
    /** Of those, the held pictures (the floor's). */
    heldPictures = 0;
    heldBytes = 0;
    /** Held pictures' canvases copied and not yet given back, waiting on the GPU to be done with them. */
    copiesInFlight = 0;
    /** Data pictures (masks) on the GPU, and their bytes. */
    dataPictures = 0;
    dataBytes = 0;
    /** Every texture the executor holds: the atlas, pictures' own, data pictures', targets and the frame's own. */
    textureBytes = 0;
    /** Pictures left out of the frame because they weren't ready to draw (their sprite's picture hadn't come). */
    skipped = 0;
}

/** Each Blend's blend state, for premultiplied colour (as a canvas composites). Multiply is right over an opaque destination only. */
const BLEND_STATES : readonly GPUBlendState[] = [
    /* Blend.NORMAL */ { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } },
    /* Blend.ADD */ { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } },
    /* Blend.MULTIPLY */ { color: { srcFactor: 'dst', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } },
    // Screen, premultiplied: s + d - s·d for colour and alpha alike.
    /* Blend.SCREEN */ { color: { srcFactor: 'one', dstFactor: 'one-minus-src' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } },
];

const INSTANCE_BYTES = INSTANCE_FLOATS * 4;
/** A flat normal as a companion plane keeps it: (0, 0, 1), each of x, y and z from -1 to 1 as 0 to 255. */
const FLAT_PLANE = new Uint8Array([128, 128, 255, 255]);
const VERTEX_BYTES = VERTEX_FLOATS * 4;
const LINE_BYTES = LINE_FLOATS * 4;
const BYTES_PER_PIXEL = 4;
/** How many strips a picture held in parts is copied in (`holdInParts`). */
export const PARTS = 8;
/** The look's uniform: three vec4s. */
const LOOK_FLOATS = 12;
/** A quad's corners, as a triangle strip. */
const QUAD_CORNERS = 4;
/** A backdrop's one full-screen triangle. */
const BACKDROP_CORNERS = 3;

/** A target's texture (and its stencil's, if it has one), kept by the target. */
class TargetTexture {
    constructor(readonly texture : GPUTexture, readonly view : GPUTextureView, readonly arrayView : GPUTextureView, readonly group : GPUBindGroup,
        readonly stencilTexture : GPUTexture | null, readonly stencil : GPUTextureView | null, readonly bytesPerPixel : number) {}
}

/** A target's stencil's format. */
const STENCIL_FORMAT : GPUTextureFormat = 'stencil8';
/** A stencil attachment no pipeline of the executor's own reads or writes. */
const STENCIL_KEPT : GPUDepthStencilState = { format: STENCIL_FORMAT };

/** The frame's own colour texture, for a backdrop to read back. */
class FrameTexture {
    constructor(readonly texture : GPUTexture, readonly view : GPUTextureView, readonly group : GPUBindGroup, readonly width : number, readonly height : number) {}
}

/** Every shader message, for whoever's checking (the gallery, the comparison tool). */
export interface ShaderMessage {
    readonly shader : string;
    readonly type : GPUCompilationMessageType;
    readonly line : number;
    readonly message : string;
}

/** Everything made on one device: made again on a new one after a loss. */
class Resources implements PictureFinder {
    readonly device : GPUDevice;
    readonly format : GPUTextureFormat;
    readonly atlas : SpriteAtlas;
    /** The transient pictures' (words'), bounded: see `SpriteAtlas`. */
    readonly transient : SpriteAtlas;
    readonly own : OwnTextures;
    /** Held pictures' canvases copied on this device and not yet given back (see `CopiesInFlight`). */
    readonly inFlight : CopiesInFlight;
    readonly data : DataTextures;
    /** Every pipeline made so far, by what it draws, its blend, the format it draws onto and whether a stencil goes with it. */
    readonly #pipelines = new Map<string, GPURenderPipeline>();
    readonly #makePipeline : (pipeline : Pipeline, blend : Blend, format : GPUTextureFormat, stencil : boolean) => GPURenderPipeline;
    /** What a module's look's pipelines are made to fit. */
    readonly lookLayouts : LookLayouts;
    readonly shared : GPUBindGroup;
    readonly pictureLayout : GPUBindGroupLayout;
    readonly maskLayout : GPUBindGroupLayout;
    readonly messages : Promise<ShaderMessage[]>;
    #blank : GPUBindGroup;
    /** The companion plane of a picture with none: one flat normal, pointing straight out of the picture. */
    readonly #flatPlane : GPUTextureView;
    /** The mask bound where a batch has none: blank. */
    #blankMask : GPUBindGroup;
    /** The binding of a picture with nothing on this device (a held picture held on one since lost): see-through. */
    readonly nothing = {};
    /** Says which described textures are ready to draw (their pictures come from sheets). */
    gate : PictureGate = PAINTED_HERE;
    /** Told a key a described texture was drawn by that isn't here, though its gate thought it was. */
    onMissing : ((key : string) => void) | null = null;
    #atlasGroup : GPUBindGroup | null = null;
    #atlasGeneration = -1;
    #transientGroup : GPUBindGroup | null = null;
    #transientGeneration = -1;
    #targets = new Map<DrawTarget, TargetTexture>();
    readonly #frames : (FrameTexture | null)[] = [null, null];
    instances : GPUBuffer;
    vertices : GPUBuffer;
    lines : GPUBuffer;
    readonly #made : GPUTexture[] = [];

    constructor(device : GPUDevice, format : GPUTextureFormat, grey : GreyLook, budgets : AtlasBudgets) {
        this.device = device;
        this.format = format;
        this.atlas = new SpriteAtlas(device, budgets.spritePage, budgets.spritePages);
        this.transient = new SpriteAtlas(device, budgets.transientPage, budgets.transientPages, WhenFull.START_AGAIN);
        this.own = new OwnTextures(device);
        this.inFlight = new CopiesInFlight(() => device.queue.onSubmittedWorkDone());
        const sharedLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
                { binding: 1, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
            ],
        });
        // A picture, and its companion plane (flat for a picture with none): only a look reads the plane.
        this.pictureLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
                { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
            ],
        });
        const flat = this.#texture(1, 1, 'rgba8unorm', TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST);
        device.queue.writeTexture({ texture: flat }, FLAT_PLANE, { bytesPerRow: 4 }, { width: 1, height: 1 });
        this.#flatPlane = flat.createView({ dimension: '2d-array' });
        this.maskLayout = device.createBindGroupLayout({
            entries: [{ binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d' } }],
        });
        this.data = new DataTextures(device, this.maskLayout, (view) => this.#pictureGroup(view));
        const layout = device.createPipelineLayout({ bindGroupLayouts: [sharedLayout, this.pictureLayout, this.maskLayout] });
        const look = device.createBuffer({ size: LOOK_FLOATS * 4, usage: BufferUse.UNIFORM | BufferUse.COPY_DST });
        device.queue.writeBuffer(look, 0, greyUniform(grey, LOOK_FLOATS));
        const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
        this.shared = device.createBindGroup({ layout: sharedLayout, entries: [{ binding: 0, resource: { buffer: look } }, { binding: 1, resource: sampler }] });
        const quad = device.createShaderModule({ label: 'quad', code: quadShader });
        const mesh = device.createShaderModule({ label: 'mesh', code: meshShader });
        this.messages = Promise.all([messagesOf('quad', quad), messagesOf('mesh', mesh)]).then((both) => [...both[0], ...both[1]]);
        const quadBuffers : GPUVertexBufferLayout[] = [{
            arrayStride: INSTANCE_BYTES,
            stepMode: 'instance',
            attributes: Array.from({ length: INSTANCE_FLOATS / 4 }, (_, k) => ({ shaderLocation: k, offset: k * 16, format: 'float32x4' as GPUVertexFormat })),
        }];
        const meshBuffers : GPUVertexBufferLayout[] = [{
            arrayStride: VERTEX_BYTES,
            stepMode: 'vertex',
            attributes: [
                { shaderLocation: 0, offset: VertexAt.CLIP * 4, format: 'float32x2' },
                { shaderLocation: 1, offset: VertexAt.POINT * 4, format: 'float32x2' },
                { shaderLocation: 2, offset: VertexAt.REACH * 4, format: 'float32' },
                { shaderLocation: 3, offset: VertexAt.INNER * 4, format: 'float32x4' },
                { shaderLocation: 4, offset: VertexAt.OUTER * 4, format: 'float32x4' },
                { shaderLocation: 5, offset: VertexAt.UV * 4, format: 'float32x2' },
                { shaderLocation: 6, offset: VertexAt.LAYER * 4, format: 'float32' },
            ],
        }];
        const lineBuffers : GPUVertexBufferLayout[] = [{
            arrayStride: LINE_BYTES,
            stepMode: 'vertex',
            attributes: [
                { shaderLocation: 0, offset: LineAt.CLIP * 4, format: 'float32x2' },
                { shaderLocation: 1, offset: LineAt.POINT * 4, format: 'float32x2' },
                { shaderLocation: 2, offset: LineAt.REACH * 4, format: 'float32' },
                { shaderLocation: 3, offset: LineAt.COLOUR * 4, format: 'unorm8x4' },
            ],
        }];
        const pipeline = (module : GPUShaderModule, entry : string, buffers : GPUVertexBufferLayout[], topology : GPUPrimitiveTopology, blend : GPUBlendState | undefined,
            targetFormat : GPUTextureFormat, stencil : boolean, fragment = entry) =>
            device.createRenderPipeline({
                layout,
                vertex: { module, entryPoint: `${entry}Vertex`, buffers },
                fragment: { module, entryPoint: `${fragment}Fragment`, targets: [{ format: targetFormat, blend }] },
                primitive: { topology },
                depthStencil: stencil ? STENCIL_KEPT : undefined,
            });
        this.#makePipeline = (kind, blend, targetFormat, stencil) => {
            switch (kind) {
                case Pipeline.QUAD:
                    return pipeline(quad, 'quad', quadBuffers, 'triangle-strip', BLEND_STATES[blend], targetFormat, stencil);
                case Pipeline.MESH:
                    return pipeline(mesh, 'mesh', meshBuffers, 'triangle-list', BLEND_STATES[blend], targetFormat, stencil);
                case Pipeline.BACKDROP:
                    return pipeline(quad, 'backdrop', quadBuffers, 'triangle-list', undefined, targetFormat, stencil);
                case Pipeline.LINE:
                    return pipeline(mesh, 'line', lineBuffers, 'triangle-list', BLEND_STATES[blend], targetFormat, stencil, 'mesh');
            }
        };
        // The canvas's are made now, as they always were: the first frame doesn't wait on them.
        for (const kind of [Pipeline.QUAD, Pipeline.MESH, Pipeline.BACKDROP, Pipeline.LINE]) {
            for (let blend = Blend.NORMAL; blend <= Blend.SCREEN; blend++) {
                this.pipeline(kind, blend, format, false);
                if (kind === Pipeline.BACKDROP) break;
            }
        }
        this.lookLayouts = { shared: sharedLayout, picture: this.pictureLayout, mask: this.maskLayout, instances: quadBuffers };
        const blank = this.#texture(1, 1, 'rgba8unorm', TextureUse.TEXTURE_BINDING);
        this.#blank = this.#pictureGroup(blank.createView({ dimension: '2d-array' }));
        this.#blankMask = device.createBindGroup({ layout: this.maskLayout, entries: [{ binding: 0, resource: blank.createView() }] });
        this.instances = device.createBuffer({ size: INSTANCE_BYTES * 256, usage: BufferUse.VERTEX | BufferUse.COPY_DST });
        this.vertices = device.createBuffer({ size: VERTEX_BYTES * 256, usage: BufferUse.VERTEX | BufferUse.COPY_DST });
        this.lines = device.createBuffer({ size: LINE_BYTES * 1024, usage: BufferUse.VERTEX | BufferUse.COPY_DST });
    }

    /** The pipeline for what a batch draws, its blend (none for a backdrop), the format it draws onto and whether a stencil goes with it: made the first time it's asked for. */
    pipeline(kind : Pipeline, blend : Blend, format : GPUTextureFormat, stencil : boolean) : GPURenderPipeline {
        const key = `${kind} ${kind === Pipeline.BACKDROP ? 0 : blend} ${format} ${stencil ? 1 : 0}`;
        let made = this.#pipelines.get(key);
        if (made === undefined) {
            made = this.#makePipeline(kind, kind === Pipeline.BACKDROP ? Blend.NORMAL : blend, format, stencil);
            this.#pipelines.set(key, made);
        }
        return made;
    }

    #texture(width : number, height : number, format : GPUTextureFormat, usage : GPUTextureUsageFlags) : GPUTexture {
        const texture = this.device.createTexture({ size: { width, height }, format, usage });
        this.#made.push(texture);
        return texture;
    }

    /** Lets go of a texture made here before its time. */
    #destroy(texture : GPUTexture) {
        const at = this.#made.indexOf(texture);
        if (at >= 0) this.#made.splice(at, 1);
        texture.destroy();
    }

    #pictureGroup(view : GPUTextureView, plane : GPUTextureView | null = null) : GPUBindGroup {
        return this.device.createBindGroup({ layout: this.pictureLayout, entries: [{ binding: 0, resource: view }, { binding: 1, resource: plane ?? this.#flatPlane }] });
    }

    /** Where a picture is on the GPU: in the atlas, in a texture of its own if it's big, or a target's texture. False for one not ready. */
    find(picture : Picture, spot : PictureSpot) : boolean {
        spot.hasPlane = false;
        if (picture instanceof DrawTarget) {
            spot.binding = this.target(picture);
            spot.layer = 0;
            spot.u0 = 0;
            spot.v0 = 0;
            spot.u1 = 1;
            spot.v1 = 1;
            return true;
        }
        if (picture instanceof HeldPicture) {
            if (!this.own.findHeld(picture, spot)) {
                spot.binding = this.nothing;
                spot.layer = 0;
            }
            return true;
        }
        if (picture instanceof TransientTexture && !picture.isDescribed) {
            this.transient.find(picture, spot);
            return true;
        }
        if (picture instanceof DataPicture) {
            spot.binding = this.data.find(picture);
            spot.layer = 0;
            spot.u0 = 0;
            spot.v0 = 0;
            spot.u1 = 1;
            spot.v1 = 1;
            return true;
        }
        if (picture.isDescribed) {
            const key = picture.key;
            if (key === null || !this.gate.isReady(picture)) return false;
            if (picture instanceof TransientTexture ? this.transient.findKey(key, spot) : this.atlas.findKey(key, spot) || this.own.findKey(key, spot)) return true;
            this.onMissing?.(key);
            return false;
        }
        const img = picture.img;
        if (SpriteAtlas.fits(img.width, img.height)) this.atlas.find(picture, spot);
        else this.own.find(picture, spot);
        return true;
    }

    /**
     * Copies each picture of a sheet in, kept by its key: into the atlas, or a texture of its own if it's big. A picture with a
     * companion plane (`SheetPicture.hasPlane`) takes it from the plane sheet at the same place.
     */
    takeSheet(sheet : HeldSource, pictures : readonly SheetPicture[], planes : HeldSource | null) {
        for (let i = 0; i < pictures.length; i++) {
            const picture = pictures[i];
            const plane = picture.hasPlane ? planes : null;
            if (picture.isTransient) this.transient.takeFromSheet(picture.key, sheet, picture.x, picture.y, picture.pixelWidth, picture.pixelHeight);
            else if (SpriteAtlas.fits(picture.pixelWidth, picture.pixelHeight)) this.atlas.takeFromSheet(picture.key, sheet, picture.x, picture.y, picture.pixelWidth, picture.pixelHeight, plane);
            else this.own.takeFromSheet(picture.key, sheet, picture.x, picture.y, picture.pixelWidth, picture.pixelHeight, plane);
        }
    }

    /** The keys of every picture taken from a sheet and held here. */
    get sheetKeys() : string[] {
        return [...this.atlas.keys, ...this.transient.keys, ...this.own.keys];
    }

    findMask(mask : DataPicture) : object {
        return this.data.find(mask);
    }

    /** The bind group for the mask a batch has bound (blank for none). */
    maskGroup(binding : object | null) : GPUBindGroup {
        return binding instanceof DataTexture ? binding.group : this.#blankMask;
    }

    /** A target's texture, made the first time it's used, and made again (the old one let go of) whenever it's been resized. */
    target(target : DrawTarget) : TargetTexture {
        let made = this.#targets.get(target);
        if (made !== undefined && (made.texture.width !== target.width || made.texture.height !== target.height)) {
            this.#destroy(made.texture);
            if (made.stencilTexture !== null) this.#destroy(made.stencilTexture);
            made = undefined;
        }
        if (made === undefined) {
            const isFloat = target.format === TargetFormat.HALF_FLOAT;
            const texture = this.#texture(target.width, target.height, isFloat ? 'rgba16float' : this.format, TextureUse.RENDER_ATTACHMENT | TextureUse.TEXTURE_BINDING);
            const arrayView = texture.createView({ dimension: '2d-array' });
            const stencil = target.stencil ? this.#texture(target.width, target.height, STENCIL_FORMAT, TextureUse.RENDER_ATTACHMENT) : null;
            made = new TargetTexture(texture, texture.createView(), arrayView, this.#pictureGroup(arrayView), stencil, stencil?.createView() ?? null,
                (isFloat ? 8 : 4) + (target.stencil ? 1 : 0));
            this.#targets.set(target, made);
        }
        return made;
    }

    /** The frame's own colour texture `index` (two, taken in turn), the canvas's size. */
    frame(index : number, width : number, height : number) : FrameTexture {
        const slot = index % 2;
        let made = this.#frames[slot];
        if (made === null || made.width !== width || made.height !== height) {
            if (made !== null) this.#destroy(made.texture);
            const texture = this.#texture(width, height, this.format, TextureUse.RENDER_ATTACHMENT | TextureUse.TEXTURE_BINDING);
            made = new FrameTexture(texture, texture.createView(), this.#pictureGroup(texture.createView({ dimension: '2d-array' })), width, height);
            this.#frames[slot] = made;
        }
        return made;
    }

    /** The bind group for what a batch has bound. */
    group(binding : object | null, width : number, height : number) : GPUBindGroup {
        if (binding === null || binding === this.nothing) return this.#blank;
        if (binding === this.atlas) {
            if (this.#atlasGroup === null || this.#atlasGeneration !== this.atlas.generation) {
                this.#atlasGroup = this.#pictureGroup(this.atlas.view, this.atlas.planesView);
                this.#atlasGeneration = this.atlas.generation;
            }
            return this.#atlasGroup;
        }
        if (binding === this.transient) {
            if (this.#transientGroup === null || this.#transientGeneration !== this.transient.generation) {
                this.#transientGroup = this.#pictureGroup(this.transient.view);
                this.#transientGeneration = this.transient.generation;
            }
            return this.#transientGroup;
        }
        if (binding instanceof OwnTexture) {
            binding.bindGroup ??= this.#pictureGroup(binding.view, binding.planeView);
            return binding.bindGroup;
        }
        if (binding instanceof TargetTexture) return binding.group;
        if (binding instanceof DataTexture) return this.data.pictureGroup(binding);
        if (binding instanceof FrameSource) return this.frame(binding.index, width, height).group;
        throw new Error('A binding the GPU executor never made');
    }

    /** Room for this many bytes of instances, of vertices and of line vertices. */
    room(instanceBytes : number, vertexBytes : number, lineBytes : number) {
        if (instanceBytes > this.instances.size) {
            this.instances.destroy();
            this.instances = this.device.createBuffer({ size: grownSize(this.instances.size, instanceBytes), usage: BufferUse.VERTEX | BufferUse.COPY_DST });
        }
        if (vertexBytes > this.vertices.size) {
            this.vertices.destroy();
            this.vertices = this.device.createBuffer({ size: grownSize(this.vertices.size, vertexBytes), usage: BufferUse.VERTEX | BufferUse.COPY_DST });
        }
        if (lineBytes > this.lines.size) {
            this.lines.destroy();
            this.lines = this.device.createBuffer({ size: grownSize(this.lines.size, lineBytes), usage: BufferUse.VERTEX | BufferUse.COPY_DST });
        }
    }

    /** The bytes held in the targets' and the frame's own textures. */
    get ownBytes() : number {
        let bytes = 0;
        for (const target of this.#targets.values()) bytes += target.texture.width * target.texture.height * target.bytesPerPixel;
        for (const frame of this.#frames) if (frame !== null) bytes += frame.width * frame.height * BYTES_PER_PIXEL;
        return bytes;
    }

    destroy() {
        this.inFlight.flush();
        this.atlas.reset();
        this.transient.reset();
        this.own.reset();
        this.data.reset();
        for (const texture of this.#made) texture.destroy();
        this.instances.destroy();
        this.vertices.destroy();
        this.lines.destroy();
    }
}

function grownSize(size : number, needed : number) : number {
    let grown = size;
    while (grown < needed) grown *= 2;
    return grown;
}

async function messagesOf(shader : string, module : GPUShaderModule) : Promise<ShaderMessage[]> {
    const info = await module.getCompilationInfo();
    const messages = info.messages.map((message) => ({ shader, type: message.type, line: message.lineNum, message: message.message }));
    for (const message of messages) {
        const text = `[gpu] ${message.shader}.wgsl line ${message.line}: ${message.type}: ${message.message}`;
        if (message.type === 'error') console.error(text);
        else console.warn(text);
    }
    return messages;
}

export class GpuExecutor implements DrawExecutor {
    /** The last frame's counts. */
    readonly counts = new GpuFrameCounts();
    readonly gpu : GpuDevice;
    readonly #batcher = new Batcher();
    #resources : Resources;
    /**
     * Told once a lost device has been replaced: every held picture went with it, and whoever painted them paints them
     * again and hands them over afresh (`ChunkBitmaps.repaintAll`). Until then they're drawn as nothing.
     */
    onHeldLost : (() => void) | null = null;
    onPicturesLost : ((keys : readonly string[]) => void) | null = null;
    /**
     * Told once a lost device has been replaced, with the new one, after the executor has made everything of its own on it again
     * and every custom step's `setup` has run: for what a game keeps on the device itself.
     */
    onDeviceRebuilt : ((device : GPUDevice) => void) | null = null;
    #gate : PictureGate = PAINTED_HERE;
    /** The modules that play custom steps, by kind. */
    readonly #extensions = new Map<number, CustomPass>();
    /** The looks modules added, by number (`SpriteEdit.look`). */
    readonly #looks = new Map<number, SpriteLook>();
    readonly #context = new CustomContext();

    /** How a picture drawn with some grey is greyed (the game's look). */
    readonly #grey : GreyLook;
    /** How big the atlases may grow (the game's budgets, or the defaults). */
    readonly #budgets : AtlasBudgets;

    constructor(gpu : GpuDevice, grey : GreyLook, budgets : AtlasBudgets = new AtlasBudgets()) {
        this.gpu = gpu;
        this.#grey = grey;
        this.#budgets = budgets;
        this.#resources = this.#made();
        gpu.onRebuilt = () => {
            // Everything on the lost device is gone with it: made again, every picture asked for again as it's drawn, and the held ones handed over again.
            // Canvases still waiting on a copy to it go back now: nothing reads them any more.
            const lost = this.#resources.sheetKeys;
            this.#resources.inFlight.flush();
            this.#resources = this.#made();
            for (const extension of this.#extensions.values()) extension.setup(gpu.device, gpu.format, this.#resources.lookLayouts);
            for (const look of this.#looks.values()) look.setup(gpu.device, this.#resources.lookLayouts);
            if (lost.length > 0) this.onPicturesLost?.(lost);
            this.onHeldLost?.();
            this.onDeviceRebuilt?.(gpu.device);
        };
        const context = this.#context;
        context.counts = this.counts;
        context.find = (picture, spot) => this.#resources.find(picture, spot);
        context.pictureGroup = (spot) => this.#resources.group(spot.binding, context.width, context.height);
    }

    /**
     * Draws the sprites drawn with look `look` (a number above 0: `SpriteEdit.look`) by a module's own pipelines from now on: its
     * `setup` is run now, and again on each new device after a loss. A sprite drawn with a look nobody added throws as it's played.
     */
    addLook(look : number, sprites : SpriteLook) {
        if (look <= 0 || this.#looks.has(look)) throw new Error(`Look ${look} is the executor's own or added already`);
        this.#looks.set(look, sprites);
        sprites.setup(this.gpu.device, this.#resources.lookLayouts);
    }

    /**
     * Plays the custom steps of one kind (`DrawList.custom(kind, ...)`) with `pass` from now on: its `setup` is run now, and again
     * on each new device after a loss. A list with a step of a kind nobody plays throws as it's played.
     */
    extend(kind : number, pass : CustomPass) {
        if (this.#extensions.has(kind)) throw new Error(`Custom steps of kind ${kind} are played already`);
        this.#extensions.set(kind, pass);
        pass.setup(this.gpu.device, this.gpu.format, this.#resources.lookLayouts);
    }

    #made() : Resources {
        const resources = new Resources(this.gpu.device, this.gpu.format, this.#grey, this.#budgets);
        resources.gate = this.#gate;
        resources.atlas.onLost = (keys) => this.onPicturesLost?.(keys);
        resources.transient.onLost = (keys) => this.onPicturesLost?.(keys);
        resources.onMissing = (key) => this.onPicturesLost?.([key]);
        return resources;
    }

    /**
     * Says which described textures are ready to draw: the page's picture supply. Until it's given, every one is (and none is
     * found). Read back by a game that waits for its pictures before it plays (`isReady` asks for any not come yet).
     */
    get pictures() : PictureGate {
        return this.#gate;
    }

    set pictures(gate : PictureGate) {
        this.#gate = gate;
        this.#resources.gate = gate;
    }

    takeSheet(sheet : HeldSource, pictures : readonly SheetPicture[], done : () => void, planes : HeldSource | null = null) {
        const resources = this.#resources;
        resources.takeSheet(sheet, pictures, planes);
        resources.inFlight.add(done);
    }

    /** Every shader's compilation messages (none, when all is well). */
    get shaderMessages() : Promise<ShaderMessage[]> {
        return this.#resources.messages;
    }

    /** The atlas starts again, and every big picture from a sheet is let go: every sprite was painted afresh. */
    forgetPictures() {
        const resources = this.#resources;
        resources.atlas.reset();
        resources.transient.reset();
        const lost = resources.own.forgetKeys();
        if (lost.length > 0) this.onPicturesLost?.(lost);
    }

    /** Lets go of a picture's own texture (a big picture no longer drawn). */
    release(texture : Texture) {
        this.#resources.own.release(texture);
    }

    /**
     * Copies a finished picture into a texture of its own, drawn by what it gives back. `free` is called once the copy is
     * done (`CopiesInFlight`): not before, so the canvas is neither painted on nor reused while the GPU may still read it.
     */
    hold(picture : HeldSource, free : () => void, plane : PlaneSource | null = null) : HeldPicture {
        const held = new HeldPicture(picture.width, picture.height);
        const resources = this.#resources;
        resources.own.hold(held, picture, plane);
        resources.inFlight.add(free);
        return held;
    }

    /**
     * As `hold`, a strip at a time (see HeldInParts): its texture is made now and its pixels copied in as the caller
     * finds the time, PARTS strips in all. `free` is called once the last copy made is done, whether it was all copied or stopped.
     */
    holdInParts(picture : HeldSource, free : () => void) : HeldInParts {
        const held = new HeldPicture(picture.width, picture.height);
        this.#resources.own.holdEmpty(held);
        const rows = Math.max(1, Math.ceil(picture.height / PARTS));
        const strips = Math.ceil(picture.height / rows);
        let copied = 0, isOver = false;
        // Whichever device is current: one lost and replaced since takes nothing, and frees at once.
        const over = () => {
            if (isOver) return;
            isOver = true;
            this.#resources.inFlight.add(free);
        };
        const copyNext = () => {
            if (isOver || copied >= strips) return;
            const y = copied * rows;
            this.#resources.own.copyRows(held, picture, y, Math.min(rows, picture.height - y));
            copied++;
            if (copied >= strips) over();
        };
        return {
            held,
            get isDone() { return copied >= strips; },
            get copied() { return copied; },
            copyNext,
            finish: () => {
                while (!isOver && copied < strips) copyNext();
            },
            stop: over,
        };
    }

    letGo(picture : HeldPicture | DataPicture) {
        if (picture instanceof DataPicture) this.#resources.data.release(picture);
        else this.#resources.own.release(picture);
    }

    play(list : DrawList, width : number, height : number) {
        // A bounded atlas that filled last frame starts again before anything is placed in it; the sprites' counts frames, to know which pages are idle.
        this.#resources.transient.beginFrame();
        this.#resources.atlas.beginFrame();
        // Built even while a lost device is replaced (what it copies to the old one goes nowhere).
        this.#batcher.build(list, width, height, this.#resources);
        if (this.gpu.isReady) this.#draw(width, height);
    }

    #draw(width : number, height : number) {
        const resources = this.#resources, device = resources.device, batcher = this.#batcher, counts = this.counts;
        const instanceBytes = batcher.instanceCount * INSTANCE_BYTES, vertexBytes = batcher.vertexCount * VERTEX_BYTES, lineBytes = batcher.lineCount * LINE_BYTES;
        resources.room(instanceBytes, vertexBytes, lineBytes);
        if (instanceBytes > 0) device.queue.writeBuffer(resources.instances, 0, batcher.instances.buffer, batcher.instances.byteOffset, instanceBytes);
        if (vertexBytes > 0) device.queue.writeBuffer(resources.vertices, 0, batcher.vertices.buffer, batcher.vertices.byteOffset, vertexBytes);
        if (lineBytes > 0) device.queue.writeBuffer(resources.lines, 0, batcher.lines.buffer, batcher.lines.byteOffset, lineBytes);
        const canvasView = this.gpu.context.getCurrentTexture().createView();
        const encoder = device.createCommandEncoder();
        let begun = 0, customPasses = 0, customDraws = 0;
        for (let p = 0; p < batcher.passCount; p++) {
            const pass = batcher.passes[p];
            // A pass that neither clears nor draws (the frame's, after a list's last custom step) has nothing to do.
            if (pass.custom === null && !pass.clears && pass.batchCount === 0) continue;
            const view = pass.target !== null ? resources.target(pass.target).view
                : pass.frame === batcher.frameTextures - 1 ? canvasView : resources.frame(pass.frame, width, height).view;
            if (pass.custom !== null) {
                const extension = this.#extensions.get(pass.customKind);
                if (extension === undefined) throw new Error(`No module plays custom steps of kind ${pass.customKind}`);
                const context = this.#context;
                context.device = device;
                context.format = resources.format;
                context.payload = pass.custom;
                context.frameView = view;
                context.width = width;
                context.height = height;
                context.space.set(pass.space);
                const passes = counts.passes, draws = counts.drawCalls;
                extension.encode(encoder, context);
                customPasses += counts.passes - passes;
                customDraws += counts.drawCalls - draws;
                counts.passes = passes;
                counts.drawCalls = draws;
                continue;
            }
            const [red, green, blue, alpha] = pass.clear;
            begun++;
            const target = pass.target === null ? null : resources.target(pass.target);
            const stencil = target !== null && target.stencil !== null;
            const format = target === null ? resources.format : target.texture.format;
            const render = encoder.beginRenderPass({
                colorAttachments: [{
                    view,
                    loadOp: pass.clears ? 'clear' : 'load',
                    storeOp: 'store',
                    clearValue: { r: red * alpha, g: green * alpha, b: blue * alpha, a: alpha },
                }],
                depthStencilAttachment: stencil ? { view: target.stencil!, stencilLoadOp: 'clear', stencilClearValue: 0, stencilStoreOp: 'discard' } : undefined,
            });
            render.setBindGroup(0, resources.shared);
            let scissored = false;
            for (let b = pass.firstBatch; b < pass.firstBatch + pass.batchCount; b++) {
                const batch = batcher.batches[b];
                // Kept within its box (already whole pixels within the pass), or the whole pass again after one that was.
                if (batch.scissored) {
                    const box = batch.scissor;
                    if (box[2] <= box[0] || box[3] <= box[1]) continue;
                    render.setScissorRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
                    scissored = true;
                } else if (scissored) {
                    render.setScissorRect(0, 0, pass.width, pass.height);
                    scissored = false;
                }
                if (batch.look !== 0) {
                    const look = this.#looks.get(batch.look);
                    if (look === undefined) throw new Error(`No look ${batch.look} was added`);
                    render.setPipeline(look.pipeline(batch.blend, format, stencil));
                    look.bind(render);
                } else {
                    render.setPipeline(resources.pipeline(batch.pipeline, batch.blend, format, stencil));
                }
                render.setBindGroup(1, resources.group(batch.binding, width, height));
                render.setBindGroup(2, resources.maskGroup(batch.mask));
                if (batch.pipeline === Pipeline.MESH) {
                    render.setVertexBuffer(0, resources.vertices);
                    render.draw(batch.count, 1, batch.first, 0);
                } else if (batch.pipeline === Pipeline.LINE) {
                    render.setVertexBuffer(0, resources.lines);
                    render.draw(batch.count, 1, batch.first, 0);
                } else {
                    render.setVertexBuffer(0, resources.instances);
                    render.draw(batch.pipeline === Pipeline.BACKDROP ? BACKDROP_CORNERS : QUAD_CORNERS, batch.count, 0, batch.first);
                }
            }
            render.end();
        }
        device.queue.submit([encoder.finish()]);
        counts.drawCalls = batcher.batchCount + customDraws;
        counts.passes = begun + customPasses;
        counts.instances = batcher.instanceCount;
        counts.vertices = batcher.vertexCount;
        counts.lineVertices = batcher.lineCount;
        counts.bytesUploaded = instanceBytes + vertexBytes + lineBytes + resources.atlas.takeUploaded() + resources.transient.takeUploaded() + resources.own.takeUploaded() + resources.data.takeUploaded();
        const atlas = resources.atlas;
        counts.atlasPages = atlas.pages;
        counts.atlasPictures = atlas.pictures;
        counts.atlasUsedBytes = atlas.usedBytes;
        counts.atlasLeftBehind = atlas.leftBehind;
        counts.atlasPagesEmptied = atlas.pagesEmptied;
        counts.transientPages = resources.transient.pages;
        counts.transientRestarts = resources.transient.fullRestarts;
        counts.ownTextures = resources.own.count;
        counts.ownTextureBytes = resources.own.bytes;
        counts.heldPictures = resources.own.heldCount;
        counts.heldBytes = resources.own.heldBytes;
        counts.copiesInFlight = resources.inFlight.count;
        counts.dataPictures = resources.data.count;
        counts.dataBytes = resources.data.bytes;
        counts.textureBytes = resources.atlas.bytes + resources.transient.bytes + counts.ownTextureBytes + counts.dataBytes + resources.ownBytes;
        counts.skipped = batcher.skipped;
    }

    /** Lets go of everything on the GPU for good (this level's game is over). */
    destroy() {
        this.gpu.onRebuilt = null;
        this.#resources.destroy();
        this.gpu.destroy();
    }
}
