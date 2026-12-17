import { Blend } from '../../client/render/draw/Blend';
import type { CustomPayload } from '../../client/render/draw/CustomPayload';
import type { DrawList } from '../../client/render/draw/DrawList';
import type { PlaneSource } from '../../client/render/Texture';
import { type CustomContext, type CustomPass, PictureSpot } from '../../client/render/gpu/CustomPass';
import type { GpuExecutor } from '../../client/render/gpu/GpuExecutor';
import { BufferUse, ShaderStage, TextureUse } from '../../client/render/gpu/gpuFlags';
import type { LookLayouts, SpriteLook } from '../../client/render/gpu/SpriteLook';
import { BLUR_SHADER, COMPOSITE_SHADER, FAN_SHADER, LIT_SPRITE_SHADER, lightsAt, MEMORY_SHADER } from './hdrShaders';
import { LIGHT_FLOATS, MEMORY_FLOATS, VERTEX_FLOATS } from '../contract/lightLayout';
import type { LightFrame } from './LightFrame';
import type { Lighting } from './Lighting';

/*
 * Lighting in high dynamic range, drawn by the GPU as steps and looks of its own (the executor's renderer hooks):
 *
 * 1. The light step (`light`, said first in the frame): every light into two `rgba16float` targets the frame's size, light
 *    and glow, so lights that overlap add past 1. The remembered chunks' masks go into the glow's alpha (what's been seen);
 *    then each light in turn marks its shadows in a stencil with its own number and draws its fan only where the stencil isn't
 *    that number, so two shadows over one spot never darken it twice; then the glows. Then two blurs at half the size, across
 *    and down, softer the further from the player: the soft light.
 * 2. The sprites, drawn by the frame with its looks (`litLook`: lit by every light, their normals shaded per light; and
 *    `inSightLook`: faded by the soft light's sight as well).
 * 3. The composite step (`composite`, said after the sprites lit by it): the frame shaded by the soft light, tone mapped and
 *    doubled back through a multiplying blend, and the warm glow added over it. What's said after it (glowing eyes) is
 *    added over the lit frame.
 *
 * With lighting off (`light(list, frame, false)`) no light is drawn and the looks draw each sprite as it is.
 *
 * Its taste is its options; the game reads its frame's lights through `LightFrame`.
 */

/** How the lighting looks: the game's taste. */
export interface HdrLightingOptions {
    /** A remembered chunk's side in the world. */
    readonly memoryQuadSize : number;
    /** How bright a remembered spot out of every light is drawn, before tone mapping. */
    readonly rememberedBrightness : number;
    /** How much of a light's light shows where it's out of sight. */
    readonly outOfViewLighting : number;
    /** The tone mapping: `pow(1 - exp(-lighting × exposure), contrast) × brightestLighting`. */
    readonly exposure : number;
    readonly contrast : number;
    readonly brightestLighting : number;
    /** How soft a shadow's edge is at the player and at `softestShadowDistance` from them (in screen pixels at zoom 1). */
    readonly nearShadowSoftness : number;
    readonly farShadowSoftness : number;
    readonly softestShadowDistance : number;
    /** How strongly a normal turned away from a light darkens it (0 none), and how high above the world the lights are. */
    readonly normalMapStrength : number;
    readonly lightHeight : number;
    /** The most lights drawn: those past it are left out. */
    readonly mostLights : number;
}

/** The numbers its steps and looks are known by on the executor: a game's own, so they don't meet its other steps' and looks'. */
export interface HdrLightingIds {
    readonly lightStep : number;
    readonly compositeStep : number;
    readonly litLook : number;
    readonly inSightLook : number;
}

const CAMERA_FLOATS = 16;
const BYTES_PER_FLOAT = 4;
const FIRST_BUFFER_BYTES = 16384;
const QUAD_VERTICES = 6;
const FULLSCREEN_TRIANGLE_VERTICES = 3;
const BLUR_DOWNSCALE = 2;
const LIGHT_FORMAT : GPUTextureFormat = 'rgba16float';
const STENCIL_FORMAT : GPUTextureFormat = 'stencil8';
const FAN_VERTEX_STRIDE = VERTEX_FLOATS * BYTES_PER_FLOAT;
const MEMORY_STRIDE = MEMORY_FLOATS * BYTES_PER_FLOAT;
const UNLIT : GPUColor = { r: 0, g: 0, b: 0, a: 0 };
const UNSHADOWED = 0;
const NO_FANS_YET = -1;
const GLOW_FIELD = 7;

const PREMULTIPLIED_ALPHA : GPUBlendState = {
    color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
};
const ADDITIVE : GPUBlendState = {
    color: { srcFactor: 'one', dstFactor: 'one' },
    alpha: { srcFactor: 'one', dstFactor: 'one' },
};
/** dst × src + src × dst: the frame times twice what's drawn, which is drawn halved so its sums fit 0 to 1. */
const DOUBLED_MULTIPLY : GPUBlendState = {
    color: { srcFactor: 'dst', dstFactor: 'src' },
    alpha: { srcFactor: 'zero', dstFactor: 'one' },
};
const IGNORES_SHADOWS : GPUDepthStencilState = { format: STENCIL_FORMAT };
const MARKS_SHADOW : GPUStencilFaceState = { compare: 'always', passOp: 'replace' };
const CASTS_SHADOW : GPUDepthStencilState = { format: STENCIL_FORMAT, stencilFront: MARKS_SHADOW, stencilBack: MARKS_SHADOW };
const OUTSIDE_SHADOW : GPUStencilFaceState = { compare: 'not-equal', passOp: 'keep' };
const STOPPED_BY_SHADOWS : GPUDepthStencilState = { format: STENCIL_FORMAT, stencilFront: OUTSIDE_SHADOW, stencilBack: OUTSIDE_SHADOW };
const FAN_VERTEX : GPUVertexBufferLayout = { arrayStride: FAN_VERTEX_STRIDE, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] };
const MEMORY_INSTANCE : GPUVertexBufferLayout = { arrayStride: MEMORY_STRIDE, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] };

/** The stencil's mark for light i's shadows: never 0, the stencil's clear. */
function shadowMarkOf(lightIndex : number) : number {
    return lightIndex + 1;
}

/** The light step's payload: the frame's lights, and whether they're drawn. One kept, filled each frame. */
class LightStep implements CustomPayload {
    frame : LightFrame | null = null;
    isLit = false;

    logLine() : string {
        const frame = this.frame;
        if (frame === null || !this.isLit) return 'hdr light off';
        return `hdr light ${frame.lightCount} lights, ${frame.fanFloats / VERTEX_FLOATS} fan and ${frame.shadowFloats / VERTEX_FLOATS} shadow vertices, `
            + `${frame.memoryCount} remembered, glow ${frame.hasGlow}`;
    }
}

/** The composite step's payload. */
class CompositeStep implements CustomPayload {
    hasGlow = false;

    logLine() : string {
        return `hdr composite, glow ${this.hasGlow}`;
    }
}

/** A light and glow target pair, and the bind group reading them. */
interface LightTarget {
    readonly light : GPUTexture;
    readonly glow : GPUTexture;
    readonly attachments : GPURenderPassColorAttachment[];
    readonly asSource : GPUBindGroup;
}

interface Targets {
    readonly width : number;
    readonly height : number;
    readonly blurWidth : number;
    readonly blurHeight : number;
    readonly light : LightTarget;
    readonly blurredAcross : LightTarget;
    readonly softLight : LightTarget;
    readonly stencil : GPUTexture;
    readonly stencilAttachment : GPURenderPassDepthStencilAttachment;
}

/** What it makes on a device, made again on each new one. */
interface OnDevice {
    readonly device : GPUDevice;
    readonly format : GPUTextureFormat;
    readonly layouts : LookLayouts;
    readonly sceneLayout : GPUBindGroupLayout;
    readonly pairLayout : GPUBindGroupLayout;
    readonly lookLayout : GPUBindGroupLayout;
    readonly smoothSampler : GPUSampler;
    readonly nearestSampler : GPUSampler;
    readonly falloff : GPUTexture;
    readonly camera : GPUBuffer;
    readonly lights : GPUBuffer;
    fans : GPUBuffer;
    shadows : GPUBuffer;
    memory : GPUBuffer;
    readonly scene : GPUBindGroup;
    readonly shadow : GPURenderPipeline;
    readonly brightness : GPURenderPipeline;
    readonly glow : GPURenderPipeline;
    readonly memoryPipeline : GPURenderPipeline;
    readonly blurAcross : GPURenderPipeline;
    readonly blurDown : GPURenderPipeline;
    readonly shade : GPURenderPipeline;
    readonly warmGlow : GPURenderPipeline;
    readonly spriteModule : GPUShaderModule;
    readonly spritePipelines : Map<string, GPURenderPipeline>;
    targets : Targets | null;
    lookGroup : GPUBindGroup | null;
    fanVersion : number;
}

/** See the top of this file. Tier 2 of the `Lighting` a game calls (tier 1 is `LightMap`). */
export class HdrLighting implements Lighting {
    readonly ids : HdrLightingIds;
    readonly #options : HdrLightingOptions;
    readonly #falloff : PlaneSource;
    readonly #cameraData = new Float32Array(CAMERA_FLOATS);
    readonly #lightStep = new LightStep();
    readonly #compositeStep = new CompositeStep();
    readonly #spot = new PictureSpot();
    #on : OnDevice | null = null;
    #lightCount = 0;
    #hasGlow = false;
    #drawCalls = 0;

    /**
     * `falloff` is the picture of how a light falls off from its middle (its alpha, 1 in the middle to 0 at its radius): copied
     * as it is, straight. `ids` are the numbers its steps and looks take on the executor.
     */
    constructor(options : HdrLightingOptions, falloff : PlaneSource, ids : HdrLightingIds) {
        this.#options = options;
        this.#falloff = falloff;
        this.ids = ids;
    }

    /** Adds its steps and looks to the executor (each set up now, and again on each new device). */
    install(executor : GpuExecutor) {
        const ids = this.ids;
        const lightPass : CustomPass = {
            setup: (device, format, layouts) => this.#setup(device, format, layouts),
            encode: (encoder, context) => this.#encodeLight(encoder, context),
        };
        const compositePass : CustomPass = {
            setup: (device, format, layouts) => this.#setup(device, format, layouts),
            encode: (encoder, context) => this.#encodeComposite(encoder, context),
        };
        executor.extend(ids.lightStep, lightPass);
        executor.extend(ids.compositeStep, compositePass);
        executor.addLook(ids.litLook, this.#look('fragmentMain'));
        executor.addLook(ids.inSightLook, this.#look('fragmentInSight'));
    }

    /**
     * Says the light step: first in the frame's list, before anything is drawn. `isLit` false draws no light (the looks draw
     * every sprite as it is). The frame is read when the list is played, so it must still hold then.
     */
    light(list : DrawList, frame : LightFrame, isLit : boolean) {
        const step = this.#lightStep;
        step.frame = frame;
        step.isLit = isLit;
        list.custom(this.ids.lightStep, step);
    }

    /** Says the composite step: after the sprites the light shades, before what's added over the lit frame. Lit frames only. */
    composite(list : DrawList, frame : LightFrame) {
        this.#compositeStep.hasGlow = frame.hasGlow;
        list.custom(this.ids.compositeStep, this.#compositeStep);
    }

    /** The draw calls its steps made in the last frame. */
    get drawCalls() : number {
        return this.#drawCalls;
    }

    #setup(device : GPUDevice, format : GPUTextureFormat, layouts : LookLayouts) {
        if (this.#on !== null && this.#on.device === device) return;
        this.#on = this.#made(device, format, layouts);
    }

    #look(entryPoint : string) : SpriteLook {
        return {
            // Made with the steps (`install` extends the executor before it adds the looks, and it sets up its steps first on a new device).
            setup: () => {},
            pipeline: (blend, format, stencil) => this.#spritePipeline(entryPoint, blend, format, stencil),
            bind: (pass) => pass.setBindGroup(3, this.#lookGroup()),
        };
    }

    #made(device : GPUDevice, format : GPUTextureFormat, layouts : LookLayouts) : OnDevice {
        const everyStage = ShaderStage.VERTEX | ShaderStage.FRAGMENT;
        const sceneEntries : GPUBindGroupLayoutEntry[] = [
            { binding: 0, visibility: everyStage, buffer: { type: 'uniform' } },
            { binding: 1, visibility: everyStage, buffer: { type: 'read-only-storage' } },
            { binding: 2, visibility: everyStage, texture: {} },
            { binding: 3, visibility: everyStage, sampler: {} },
        ];
        const sceneLayout = device.createBindGroupLayout({ label: 'hdr scene', entries: sceneEntries });
        const lookLayout = device.createBindGroupLayout({
            label: 'hdr look',
            entries: [
                ...sceneEntries,
                { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: {} },
                { binding: 5, visibility: ShaderStage.FRAGMENT, texture: {} },
            ],
        });
        const pairLayout = device.createBindGroupLayout({
            label: 'hdr light pair',
            entries: [
                { binding: 0, visibility: ShaderStage.FRAGMENT, texture: {} },
                { binding: 1, visibility: ShaderStage.FRAGMENT, texture: {} },
                { binding: 2, visibility: ShaderStage.FRAGMENT, sampler: {} },
            ],
        });
        const smoothSampler = device.createSampler({ label: 'hdr smooth', magFilter: 'linear', minFilter: 'linear' });
        const nearestSampler = device.createSampler({ label: 'hdr nearest' });
        const buffer = (label : string, size : number, usage : number) => device.createBuffer({ label, size, usage: usage | BufferUse.COPY_DST });
        const camera = buffer('hdr camera', CAMERA_FLOATS * BYTES_PER_FLOAT, BufferUse.UNIFORM);
        const lights = buffer('hdr lights', this.#options.mostLights * LIGHT_FLOATS * BYTES_PER_FLOAT, BufferUse.STORAGE);
        const falloff = this.#falloffTexture(device);
        const scene = device.createBindGroup({
            label: 'hdr scene',
            layout: sceneLayout,
            entries: [
                { binding: 0, resource: { buffer: camera } },
                { binding: 1, resource: { buffer: lights } },
                { binding: 2, resource: falloff.createView() },
                { binding: 3, resource: smoothSampler },
            ],
        });
        const options = this.#options;
        const lightsShader = lightsAt(0);
        const module = (label : string, code : string) => device.createShaderModule({ label, code: lightsShader + code });
        const fanModule = module('hdr fan', FAN_SHADER), memoryModule = module('hdr memory', MEMORY_SHADER);
        const blurModule = module('hdr blur', BLUR_SHADER), compositeModule = module('hdr composite', COMPOSITE_SHADER);
        const sceneOnly = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout] });
        const withPair = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout, pairLayout] });
        const withPicture = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout, layouts.picture] });
        const addedLightAndGlow : GPUColorTargetState[] = [{ format: LIGHT_FORMAT, blend: ADDITIVE }, { format: LIGHT_FORMAT, blend: ADDITIVE }];
        const lightAndGlow : GPUColorTargetState[] = [{ format: LIGHT_FORMAT }, { format: LIGHT_FORMAT }];
        const noColour : GPUColorTargetState[] = [{ format: LIGHT_FORMAT, writeMask: 0 }, { format: LIGHT_FORMAT, writeMask: 0 }];
        const fan = (label : string, entryPoint : string, depthStencil : GPUDepthStencilState, targets = addedLightAndGlow) => device.createRenderPipeline({
            label, layout: sceneOnly, depthStencil,
            vertex: { module: fanModule, entryPoint: 'vertexMain', buffers: [FAN_VERTEX] },
            fragment: { module: fanModule, entryPoint, targets },
        });
        const blur = (label : string, blurAxisX : number, blurAxisY : number) => device.createRenderPipeline({
            label, layout: withPair,
            vertex: { module: blurModule, entryPoint: 'vertexMain' },
            fragment: { module: blurModule, entryPoint: 'fragmentMain', targets: lightAndGlow, constants: { blurAxisX, blurAxisY } },
        });
        const composite = (label : string, entryPoint : string, blend : GPUBlendState, constants : Record<string, number>) => device.createRenderPipeline({
            label, layout: withPair,
            vertex: { module: compositeModule, entryPoint: 'vertexMain' },
            fragment: { module: compositeModule, entryPoint, targets: [{ format, blend }], constants },
        });
        const on : OnDevice = {
            device, format, layouts, sceneLayout, pairLayout, lookLayout, smoothSampler, nearestSampler, falloff, camera, lights, scene,
            fans: buffer('hdr fans', FIRST_BUFFER_BYTES, BufferUse.VERTEX),
            shadows: buffer('hdr shadows', FIRST_BUFFER_BYTES, BufferUse.VERTEX),
            memory: buffer('hdr memory', FIRST_BUFFER_BYTES, BufferUse.VERTEX),
            shadow: fan('hdr shadow', 'shadowMain', CASTS_SHADOW, noColour),
            brightness: fan('hdr brightness', 'brightnessMain', STOPPED_BY_SHADOWS),
            glow: fan('hdr glow', 'glowMain', IGNORES_SHADOWS),
            memoryPipeline: device.createRenderPipeline({
                label: 'hdr memory', layout: withPicture, depthStencil: IGNORES_SHADOWS,
                vertex: { module: memoryModule, entryPoint: 'vertexMain', buffers: [MEMORY_INSTANCE], constants: { chunkSize: options.memoryQuadSize } },
                fragment: { module: memoryModule, entryPoint: 'fragmentMain', targets: addedLightAndGlow },
            }),
            blurAcross: blur('hdr blur across', 1, 0),
            blurDown: blur('hdr blur down', 0, 1),
            shade: composite('hdr shade', 'shadeMain', DOUBLED_MULTIPLY, {
                rememberedBrightness: options.rememberedBrightness, outOfViewLighting: options.outOfViewLighting,
                exposure: options.exposure, contrast: options.contrast, brightestLighting: options.brightestLighting,
            }),
            warmGlow: composite('hdr warm glow', 'warmGlowMain', ADDITIVE, { outOfViewLighting: options.outOfViewLighting, contrast: options.contrast }),
            spriteModule: device.createShaderModule({ label: 'hdr lit sprite', code: lightsAt(3) + LIT_SPRITE_SHADER }),
            spritePipelines: new Map(),
            targets: null,
            lookGroup: null,
            fanVersion: NO_FANS_YET,
        };
        return on;
    }

    #falloffTexture(device : GPUDevice) : GPUTexture {
        const source = this.#falloff;
        const size = { width: source.width, height: source.height };
        const texture = device.createTexture({
            label: 'hdr falloff', size, format: 'rgba8unorm',
            usage: TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST | TextureUse.RENDER_ATTACHMENT,
        });
        device.queue.copyExternalImageToTexture({ source }, { texture }, size);
        return texture;
    }

    #spritePipeline(entryPoint : string, blend : Blend, format : GPUTextureFormat, stencil : boolean) : GPURenderPipeline {
        const on = this.#onDevice();
        const key = `${entryPoint} ${blend} ${format} ${stencil}`;
        let pipeline = on.spritePipelines.get(key);
        if (pipeline === undefined) {
            const layouts = on.layouts;
            pipeline = on.device.createRenderPipeline({
                label: `hdr sprite ${entryPoint}`,
                layout: on.device.createPipelineLayout({ bindGroupLayouts: [layouts.shared, layouts.picture, layouts.mask, on.lookLayout] }),
                vertex: { module: on.spriteModule, entryPoint: 'vertexMain', buffers: [...layouts.instances] },
                fragment: { module: on.spriteModule, entryPoint, targets: [{ format, blend: spriteBlend(blend) }] },
                primitive: { topology: 'triangle-strip' },
                depthStencil: stencil ? IGNORES_SHADOWS : undefined,
            });
            on.spritePipelines.set(key, pipeline);
        }
        return pipeline;
    }

    #onDevice() : OnDevice {
        const on = this.#on;
        if (on === null) throw new Error('HdrLighting is used before it was installed on an executor');
        return on;
    }

    /** The looks' group 3: the camera and lights, and the soft light (the latest made, or a stand-in before any is). */
    #lookGroup() : GPUBindGroup {
        const on = this.#onDevice();
        if (on.lookGroup === null) {
            const targets = on.targets ?? this.#targetsFor(on, 1, 1);
            on.lookGroup = on.device.createBindGroup({
                label: 'hdr look',
                layout: on.lookLayout,
                entries: [
                    { binding: 0, resource: { buffer: on.camera } },
                    { binding: 1, resource: { buffer: on.lights } },
                    { binding: 2, resource: on.falloff.createView() },
                    { binding: 3, resource: on.smoothSampler },
                    { binding: 4, resource: on.nearestSampler },
                    { binding: 5, resource: targets.softLight.light.createView() },
                ],
            });
        }
        return on.lookGroup;
    }

    #encodeLight(encoder : GPUCommandEncoder, context : CustomContext) {
        const on = this.#onDevice();
        const step = context.payload as LightStep;
        const frame = step.frame!;
        const targets = this.#targetsFor(on, context.width, context.height);
        const draws = context.counts.drawCalls;
        if (step.isLit) {
            this.#writeLights(on, frame);
            this.#writeFans(on, frame);
            this.#writeShadows(on, frame);
            this.#writeRemembered(on, frame);
        } else {
            this.#lightCount = 0;
            this.#hasGlow = false;
        }
        this.#writeCamera(on, frame, targets);
        if (step.isLit) {
            this.#paintLight(on, encoder, targets, frame, context);
            this.#paintBlur(on, encoder, on.blurAcross, targets.light, targets.blurredAcross, context);
            this.#paintBlur(on, encoder, on.blurDown, targets.blurredAcross, targets.softLight, context);
        }
        this.#drawCalls = context.counts.drawCalls - draws;
    }

    #encodeComposite(encoder : GPUCommandEncoder, context : CustomContext) {
        const on = this.#onDevice();
        const targets = on.targets;
        if (targets === null) return;
        const draws = context.counts.drawCalls;
        const pass = encoder.beginRenderPass({
            label: 'hdr composite',
            colorAttachments: [{ view: context.frameView, loadOp: 'load', storeOp: 'store' }],
        });
        context.counts.passes++;
        pass.setBindGroup(0, on.scene);
        pass.setBindGroup(1, targets.softLight.asSource);
        pass.setPipeline(on.shade);
        this.#draw(pass, context, FULLSCREEN_TRIANGLE_VERTICES, 0, 0);
        if (this.#hasGlow) {
            pass.setPipeline(on.warmGlow);
            this.#draw(pass, context, FULLSCREEN_TRIANGLE_VERTICES, 0, 0);
        }
        pass.end();
        this.#drawCalls += context.counts.drawCalls - draws;
    }

    #paintLight(on : OnDevice, encoder : GPUCommandEncoder, targets : Targets, frame : LightFrame, context : CustomContext) {
        const pass = encoder.beginRenderPass({ label: 'hdr light', colorAttachments: targets.light.attachments, depthStencilAttachment: targets.stencilAttachment });
        context.counts.passes++;
        pass.setBindGroup(0, on.scene);
        if (frame.memoryCount > 0) {
            pass.setPipeline(on.memoryPipeline);
            pass.setVertexBuffer(0, on.memory);
            const spot = this.#spot;
            for (let i = 0; i < frame.memoryCount; i++) {
                if (!context.find(frame.memoryMask(i), spot)) continue;
                pass.setBindGroup(1, context.pictureGroup(spot));
                pass.draw(QUAD_VERTICES, 1, 0, i);
                context.counts.drawCalls++;
            }
        }
        const u32 = frame.u32;
        let needsBrightness = true;
        for (let i = 0; i < this.#lightCount; i++) {
            const shadowVertices = u32[frame.shadowCountOffset + i];
            pass.setStencilReference(shadowMarkOf(i));
            if (shadowVertices > 0) {
                pass.setPipeline(on.shadow);
                pass.setVertexBuffer(0, on.shadows);
                this.#draw(pass, context, shadowVertices, u32[frame.shadowFirstOffset + i], i);
                needsBrightness = true;
            }
            if (needsBrightness) {
                pass.setPipeline(on.brightness);
                pass.setVertexBuffer(0, on.fans);
                needsBrightness = false;
            }
            this.#drawFan(pass, context, frame, i);
        }
        if (this.#hasGlow) {
            pass.setPipeline(on.glow);
            pass.setVertexBuffer(0, on.fans);
            const f32 = frame.f32;
            for (let i = 0; i < this.#lightCount; i++) {
                if (f32[frame.lightOffset + i * LIGHT_FLOATS + GLOW_FIELD] > 0) this.#drawFan(pass, context, frame, i);
            }
        }
        pass.end();
    }

    #paintBlur(on : OnDevice, encoder : GPUCommandEncoder, pipeline : GPURenderPipeline, source : LightTarget, target : LightTarget, context : CustomContext) {
        const pass = encoder.beginRenderPass({ label: pipeline.label, colorAttachments: target.attachments });
        context.counts.passes++;
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, on.scene);
        pass.setBindGroup(1, source.asSource);
        this.#draw(pass, context, FULLSCREEN_TRIANGLE_VERTICES, 0, 0);
        pass.end();
    }

    #drawFan(pass : GPURenderPassEncoder, context : CustomContext, frame : LightFrame, lightIndex : number) {
        const vertices = frame.u32[frame.fanCountOffset + lightIndex];
        if (vertices > 0) this.#draw(pass, context, vertices, frame.u32[frame.fanFirstOffset + lightIndex], lightIndex);
    }

    #draw(pass : GPURenderPassEncoder, context : CustomContext, vertices : number, firstVertex : number, firstInstance : number) {
        pass.draw(vertices, 1, firstVertex, firstInstance);
        context.counts.drawCalls++;
    }

    #writeCamera(on : OnDevice, frame : LightFrame, targets : Targets) {
        const data = this.#cameraData, options = this.#options;
        data[0] = Math.trunc(frame.viewLeft);
        data[1] = Math.trunc(frame.viewTop);
        data[2] = frame.zoom;
        data[3] = options.softestShadowDistance;
        data[4] = targets.width;
        data[5] = targets.height;
        data[6] = targets.blurWidth;
        data[7] = targets.blurHeight;
        data[8] = frame.focusX;
        data[9] = frame.focusY;
        data[10] = options.nearShadowSoftness * frame.zoom;
        data[11] = options.farShadowSoftness * frame.zoom;
        data[12] = this.#lightCount;
        data[13] = options.normalMapStrength;
        data[14] = options.lightHeight;
        on.device.queue.writeBuffer(on.camera, 0, data);
    }

    #writeLights(on : OnDevice, frame : LightFrame) {
        const count = Math.min(frame.lightCount, this.#options.mostLights);
        this.#lightCount = count;
        this.#hasGlow = frame.hasGlow;
        if (count > 0) on.device.queue.writeBuffer(on.lights, 0, frame.f32, frame.lightOffset, count * LIGHT_FLOATS);
    }

    #writeFans(on : OnDevice, frame : LightFrame) {
        if (frame.fanVersion === on.fanVersion) return;
        on.fanVersion = frame.fanVersion;
        if (frame.fanFloats === 0) return;
        on.fans = bufferFitting(on.device, on.fans, frame.fanFloats * BYTES_PER_FLOAT);
        on.device.queue.writeBuffer(on.fans, 0, frame.f32, frame.fanOffset, frame.fanFloats);
    }

    #writeShadows(on : OnDevice, frame : LightFrame) {
        if (frame.shadowFloats === 0) return;
        on.shadows = bufferFitting(on.device, on.shadows, frame.shadowFloats * BYTES_PER_FLOAT);
        on.device.queue.writeBuffer(on.shadows, 0, frame.f32, frame.shadowOffset, frame.shadowFloats);
    }

    #writeRemembered(on : OnDevice, frame : LightFrame) {
        const floats = frame.memoryCount * MEMORY_FLOATS;
        if (floats === 0) return;
        on.memory = bufferFitting(on.device, on.memory, frame.memoryCount * MEMORY_STRIDE);
        on.device.queue.writeBuffer(on.memory, 0, frame.f32, frame.memoryOriginOffset, floats);
    }

    /** The targets for a frame this big, made again (and the looks' group with them) when its size changes. */
    #targetsFor(on : OnDevice, width : number, height : number) : Targets {
        const current = on.targets;
        if (current !== null && current.width === width && current.height === height) return current;
        if (current !== null) destroyTargets(current);
        const blurWidth = Math.max(1, Math.ceil(width / BLUR_DOWNSCALE)), blurHeight = Math.max(1, Math.ceil(height / BLUR_DOWNSCALE));
        const stencil = on.device.createTexture({ label: 'hdr shadow stencil', size: [width, height], format: STENCIL_FORMAT, usage: TextureUse.RENDER_ATTACHMENT });
        const targets : Targets = {
            width, height, blurWidth, blurHeight,
            light: this.#lightTarget(on, 'hdr light', width, height),
            blurredAcross: this.#lightTarget(on, 'hdr blurred across', blurWidth, blurHeight),
            softLight: this.#lightTarget(on, 'hdr soft light', blurWidth, blurHeight),
            stencil,
            stencilAttachment: { view: stencil.createView(), stencilLoadOp: 'clear', stencilClearValue: UNSHADOWED, stencilStoreOp: 'discard' },
        };
        on.targets = targets;
        on.lookGroup = null;
        return targets;
    }

    #lightTarget(on : OnDevice, label : string, width : number, height : number) : LightTarget {
        const texture = (name : string) => on.device.createTexture({
            label: name, size: [width, height], format: LIGHT_FORMAT, usage: TextureUse.RENDER_ATTACHMENT | TextureUse.TEXTURE_BINDING,
        });
        const light = texture(label), glow = texture(`${label} glow`);
        const lightView = light.createView(), glowView = glow.createView();
        const asSource = on.device.createBindGroup({
            label, layout: on.pairLayout,
            entries: [{ binding: 0, resource: lightView }, { binding: 1, resource: glowView }, { binding: 2, resource: on.smoothSampler }],
        });
        const attachments : GPURenderPassColorAttachment[] = [
            { view: lightView, loadOp: 'clear', clearValue: UNLIT, storeOp: 'store' },
            { view: glowView, loadOp: 'clear', clearValue: UNLIT, storeOp: 'store' },
        ];
        return { light, glow, attachments, asSource };
    }
}

/** A sprite's blend as the lighting draws it: source-over with premultiplied colours, or added. */
function spriteBlend(blend : Blend) : GPUBlendState {
    if (blend === Blend.NORMAL) return PREMULTIPLIED_ALPHA;
    if (blend === Blend.ADD) return ADDITIVE;
    throw new Error(`HdrLighting's looks draw only Blend.NORMAL and Blend.ADD, not ${Blend[blend]}`);
}

function destroyTargets(targets : Targets) {
    const pairs = [targets.light, targets.blurredAcross, targets.softLight];
    for (let i = 0; i < pairs.length; i++) {
        pairs[i].light.destroy();
        pairs[i].glow.destroy();
    }
    targets.stencil.destroy();
}

/** `buffer`, or a bigger one in its place (twice as big, at least) if it can't hold `bytes`. */
function bufferFitting(device : GPUDevice, buffer : GPUBuffer, bytes : number) : GPUBuffer {
    if (bytes <= buffer.size) return buffer;
    const label = buffer.label, usage = buffer.usage, size = Math.max(bytes, buffer.size * 2);
    buffer.destroy();
    return device.createBuffer({ label, size, usage });
}
