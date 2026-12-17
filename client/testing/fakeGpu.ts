import type { GpuDevice } from '../render/gpu/GpuDevice';

/*
 * A WebGPU device that draws nothing and writes down what it's asked: every render pass begun (its attachments, how each is
 * loaded, its stencil), every pipeline made and set, every draw, every write to a buffer or texture. Enough for the GPU
 * executor and a module's custom steps to run in a test with no GPU, and for the test to say what they recorded, in order.
 * `fakeGpuDevice()` wraps it as the executor's `GpuDevice`, with `loseDevice()` to play a loss and its replacement.
 */

/** A pass as it was begun: its label, what each colour attachment is (a texture's label) and how it's loaded, and its stencil's. */
export interface RecordedPass {
    readonly label : string;
    readonly colours : readonly { readonly texture : string; readonly load : GPULoadOp }[];
    readonly stencil : string | null;
}

/** A draw: in which pass (its index in `passes`), by which pipeline (its label), with what numbers, and the stencil reference set. */
export interface RecordedDraw {
    readonly pass : number;
    readonly pipeline : string;
    readonly vertexCount : number;
    readonly instanceCount : number;
    readonly firstVertex : number;
    readonly firstInstance : number;
    readonly stencilReference : number;
}

/** A write to the GPU: which call, to what (a label), and for a picture copied in, whether it was premultiplied and its colour space. */
export interface RecordedWrite {
    readonly method : 'writeBuffer' | 'writeTexture' | 'copyExternalImageToTexture';
    readonly target : string;
    readonly isPremultiplied? : boolean;
    readonly colorSpace? : string;
}

export class FakeGpuTexture {
    isDestroyed = false;

    constructor(readonly label : string, readonly width : number, readonly height : number, readonly format : GPUTextureFormat, readonly layers = 1) {}

    get depthOrArrayLayers() : number {
        return this.layers;
    }

    createView(descriptor : GPUTextureViewDescriptor = {}) {
        return { texture: this, label: this.label, dimension: descriptor.dimension ?? '2d' };
    }

    destroy() {
        this.isDestroyed = true;
    }
}

class FakeGpuBuffer {
    isDestroyed = false;

    constructor(readonly label : string, readonly size : number, readonly usage : number) {}

    destroy() {
        this.isDestroyed = true;
    }
}

/** The label of a texture, a view of one, or a buffer. */
function labelOf(thing : unknown) : string {
    const labelled = thing as { label? : string; texture? : { label : string } } | undefined;
    return labelled?.label ?? labelled?.texture?.label ?? '';
}

function sizeOf(size : GPUExtent3D) : [number, number, number] {
    if (Symbol.iterator in Object(size)) {
        const [width, height = 1, layers = 1] = [...(size as Iterable<number>)];
        return [width, height, layers];
    }
    const dictionary = size as GPUExtent3DDict;
    return [dictionary.width, dictionary.height ?? 1, dictionary.depthOrArrayLayers ?? 1];
}

/** A fake device and what it recorded. */
export function fakeGpu() {
    const passes : RecordedPass[] = [];
    const draws : RecordedDraw[] = [];
    const writes : RecordedWrite[] = [];
    const textures : FakeGpuTexture[] = [];
    const pipelines : GPURenderPipelineDescriptor[] = [];
    const submitted : number[] = [];
    let unlabelled = 0;

    const beginRenderPass = (descriptor : GPURenderPassDescriptor) => {
        const pass = passes.length;
        passes.push({
            label: descriptor.label ?? '',
            colours: [...descriptor.colorAttachments].map((attachment) => ({ texture: labelOf(attachment?.view), load: attachment?.loadOp ?? 'load' })),
            stencil: descriptor.depthStencilAttachment === undefined ? null : labelOf(descriptor.depthStencilAttachment.view),
        });
        let pipeline = '';
        let stencilReference = 0;
        return {
            setPipeline: (made : { label : string }) => {
                pipeline = made.label;
            },
            setStencilReference: (reference : number) => {
                stencilReference = reference;
            },
            setBindGroup: () => {},
            setVertexBuffer: () => {},
            setScissorRect: () => {},
            setViewport: () => {},
            draw: (vertexCount : number, instanceCount = 1, firstVertex = 0, firstInstance = 0) => {
                draws.push({ pass, pipeline, vertexCount, instanceCount, firstVertex, firstInstance, stencilReference });
            },
            end: () => {},
        };
    };

    const device = {
        createBuffer: (descriptor : GPUBufferDescriptor) => new FakeGpuBuffer(descriptor.label ?? '', descriptor.size, descriptor.usage),
        createTexture: (descriptor : GPUTextureDescriptor) => {
            const [width, height, layers] = sizeOf(descriptor.size);
            const texture = new FakeGpuTexture(descriptor.label ?? `texture ${textures.length}`, width, height, descriptor.format, layers);
            textures.push(texture);
            return texture;
        },
        createSampler: (descriptor : GPUSamplerDescriptor = {}) => ({ label: descriptor.label ?? '', ...descriptor }),
        createShaderModule: (descriptor : GPUShaderModuleDescriptor) => ({ label: descriptor.label ?? '', getCompilationInfo: () => Promise.resolve({ messages: [] }) }),
        createBindGroupLayout: (descriptor : GPUBindGroupLayoutDescriptor) => ({ label: descriptor.label ?? '' }),
        createPipelineLayout: (descriptor : GPUPipelineLayoutDescriptor) => ({ label: descriptor.label ?? '' }),
        createRenderPipeline: (descriptor : GPURenderPipelineDescriptor) => {
            pipelines.push(descriptor);
            return { label: descriptor.label ?? `pipeline ${unlabelled++}` };
        },
        createBindGroup: (descriptor : GPUBindGroupDescriptor) => ({ label: descriptor.label ?? '' }),
        createCommandEncoder: () => ({ beginRenderPass, finish: () => ({}) }),
        destroy: () => {},
        lost: new Promise<never>(() => {}),
        queue: {
            writeBuffer: (buffer : unknown) => {
                writes.push({ method: 'writeBuffer', target: labelOf(buffer) });
            },
            writeTexture: (destination : GPUTexelCopyTextureInfo) => {
                writes.push({ method: 'writeTexture', target: labelOf(destination.texture) });
            },
            copyExternalImageToTexture: (_source : unknown, destination : GPUCopyExternalImageDestInfo) => {
                writes.push({ method: 'copyExternalImageToTexture', target: labelOf(destination.texture), isPremultiplied: destination.premultipliedAlpha ?? false,
                    colorSpace: destination.colorSpace ?? 'srgb' });
            },
            submit: (buffers : readonly unknown[]) => {
                submitted.push(buffers.length);
            },
            onSubmittedWorkDone: () => Promise.resolve(),
        },
    };

    return {
        device: device as unknown as GPUDevice,
        passes,
        draws,
        writes,
        textures,
        pipelines,
        submitted,
        /** The pipelines' labels, a draw each, in order. */
        pipelinesDrawn: () => draws.map((draw) => draw.pipeline),
        /** Forgets everything recorded so far (not what was made). */
        clear() {
            passes.length = 0;
            draws.length = 0;
            writes.length = 0;
            submitted.length = 0;
        },
    };
}

export type FakeGpu = ReturnType<typeof fakeGpu>;

/**
 * A `GpuDevice` over a fake device, `width` by `height`, its canvas's format `bgra8unorm`. `loseDevice()` replaces the device with a
 * fresh fake one, as a loss and its replacement do, and tells `onRebuilt`.
 */
export function fakeGpuDevice(width = 200, height = 100) {
    let gpu = fakeGpu();
    let canvasTextures = 0;
    const context = { getCurrentTexture: () => new FakeGpuTexture(`canvas ${canvasTextures++}`, width, height, 'bgra8unorm'), configure: () => {}, unconfigure: () => {} };
    const device = {
        canvas: { width, height },
        context,
        format: 'bgra8unorm' as GPUTextureFormat,
        isReady: true,
        rebuilds: 0,
        onRebuilt: null as ((device : GpuDevice) => void) | null,
        onGone: null,
        get device() {
            return gpu.device;
        },
        destroy() {},
    };
    return {
        device: device as unknown as GpuDevice,
        /** What the device now in use has recorded. */
        get gpu() : FakeGpu {
            return gpu;
        },
        loseDevice() {
            gpu = fakeGpu();
            device.rebuilds++;
            device.onRebuilt?.(device as unknown as GpuDevice);
        },
    };
}
