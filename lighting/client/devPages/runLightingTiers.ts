/*
 * Both tiers of lighting on the same lights, side by side, drawn with WebGPU (a dev page), for the eye and for drawShots:
 * one `LightFrame` (three lights stopped by a few walls: a warm lamp that glows, a cool light and a cone) lighting one
 * small room, by `HdrLighting` (tier 2) on one canvas and by `LightMap` (tier 1) on the other. The room is drawn by one
 * function handed the `Lighting`, as a game draws its frame whichever tier it holds. The list is fixed: the same pixels
 * every time. Then the page says it's done: `window.lightingTiers`.
 */
import { Blend } from '../../../client/render/draw/Blend';
import { rgb } from '../../../client/render/draw/colour';
import { DataFormat, DataPicture } from '../../../client/render/draw/DataPicture';
import { DrawList } from '../../../client/render/draw/DrawList';
import { Space } from '../../../client/render/draw/Space';
import { GpuDevice, noGpuReason } from '../../../client/render/gpu/GpuDevice';
import { GpuExecutor, type GpuFrameCounts, type ShaderMessage } from '../../../client/render/gpu/GpuExecutor';
import type { GreyLook } from '../../../client/render/gpu/GreyLook';
import { LIGHT_FLOATS, LightAt, NOT_A_CONE } from '../../contract/lightLayout';
import { HdrLighting, type HdrLightingOptions } from '../HdrLighting';
import type { LightFrame } from '../LightFrame';
import type { Lighting } from '../Lighting';
import { LightMap, type LightMapOptions } from '../LightMap';

/** What the page tells whoever's looking: for each canvas, the frame's counts, the shaders' messages and the device's errors. */
interface TiersPage {
    done : boolean;
    counts : (GpuFrameCounts | null)[];
    shaderMessages : ShaderMessage[];
    uncapturedErrors : number;
}

/** The room, in world pixels (a canvas's CSS pixels: the zoom is the pixel ratio). */
const WIDTH = 480, HEIGHT = 320;
const TILE = 32;
const FLOOR_LIGHT = rgb(0x8a8478), FLOOR_DARK = rgb(0x6e695f), WALL = rgb(0x3b2f2a);
/** Walls: left, top, width, height each. */
const WALLS : readonly number[] = [200, 40, 20, 150, 50, 210, 130, 20, 360, 100, 70, 20];
const RAYS = 96;
/** The floats the frame keeps where: the lights, then their fans, then where each fan begins and how many vertices it has. */
const LIGHTS_AT = 0;
const FANS_AT = 128;
const FAN_TABLE_AT = 8192;
const SHADOW_TABLE_AT = FAN_TABLE_AT + 32;
const MEMORY_AT = SHADOW_TABLE_AT + 32;
const FRAME_FLOATS = MEMORY_AT + 8;

const HDR_TASTE : HdrLightingOptions = {
    memoryQuadSize: 512, rememberedBrightness: 0.12, outOfViewLighting: 1, exposure: 1.5, contrast: 1.6, brightestLighting: 1.6,
    nearShadowSoftness: 1, farShadowSoftness: 6, softestShadowDistance: 400, normalMapStrength: 0, lightHeight: 60, mostLights: 8,
};
const LIGHT_MAP_TASTE : LightMapOptions = { darkness: rgb(0x14141e), texel: 3, lightBlend: Blend.ADD, mostLights: 8, drawsUnfannedWhole: false };
const IDS = { lightStep: 1, compositeStep: 2, litLook: 1, inSightLook: 2 };

/** A light of the page's: where, how far, its colour, its glow and colour, and its cone (an aim and half its width, or none). */
interface PageLight {
    readonly x : number;
    readonly y : number;
    readonly radius : number;
    readonly colour : readonly number[];
    readonly glow : number;
    readonly glowColour : readonly number[];
    readonly cone : readonly number[] | null;
}

const LIGHTS : readonly PageLight[] = [
    { x: 120, y: 110, radius: 170, colour: [1, 0.72, 0.4], glow: 0.5, glowColour: [1, 0.6, 0.25], cone: null },
    { x: 390, y: 220, radius: 150, colour: [0.45, 0.65, 1], glow: 0, glowColour: [0, 0, 0], cone: null },
    { x: 300, y: 30, radius: 200, colour: [0.85, 1, 0.8], glow: 0, glowColour: [0, 0, 0], cone: [2.2, 0.45] },
];

/** How far a ray from (x, y) along (dx, dy) goes before a wall, up to `reach`. */
function rayReach(x : number, y : number, dx : number, dy : number, reach : number) : number {
    let nearest = reach;
    for (let w = 0; w < WALLS.length; w += 4) {
        const left = WALLS[w], top = WALLS[w + 1], right = left + WALLS[w + 2], bottom = top + WALLS[w + 3];
        let near = 0, far = nearest;
        const across = [[x, dx, left, right], [y, dy, top, bottom]];
        let misses = false;
        for (const [from, along, low, high] of across) {
            if (Math.abs(along) < 1e-9) {
                if (from < low || from > high) misses = true;
                continue;
            }
            const a = (low - from) / along, b = (high - from) / along;
            near = Math.max(near, Math.min(a, b));
            far = Math.min(far, Math.max(a, b));
        }
        if (!misses && near <= far) nearest = Math.min(nearest, near);
    }
    return nearest;
}

/** A light's visibility polygon against the walls (a cone's starting with the light itself), as x, y pairs. */
function outlineOf(light : PageLight) : number[] {
    const points : number[] = [];
    const cone = light.cone;
    if (cone !== null) points.push(light.x, light.y);
    const from = cone === null ? 0 : cone[0] - cone[1], span = cone === null ? Math.PI * 2 : cone[1] * 2;
    const rays = cone === null ? RAYS : Math.ceil(RAYS * span / (Math.PI * 2)) + 1;
    for (let k = 0; k < rays; k++) {
        const angle = from + span * k / (cone === null ? rays : rays - 1);
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const reach = rayReach(light.x, light.y, dx, dy, light.radius);
        points.push(light.x + dx * reach, light.y + dy * reach);
    }
    return points;
}

/** The page's lights as a frame, laid out as the sim lays one out: the lights, each one's fan of triangles, no shadows, one remembered chunk wholly seen. */
function lightFrame(zoom : number) : LightFrame {
    const f32 = new Float32Array(FRAME_FLOATS), u32 = new Uint32Array(f32.buffer);
    let vertex = 0;
    for (let i = 0; i < LIGHTS.length; i++) {
        const light = LIGHTS[i], at = LIGHTS_AT + i * LIGHT_FLOATS;
        f32[at + LightAt.CENTRE_X] = light.x;
        f32[at + LightAt.CENTRE_Y] = light.y;
        f32[at + LightAt.RADIUS] = light.radius;
        f32[at + LightAt.INTENSITY] = 1;
        f32.set(light.colour, at + LightAt.RED);
        f32[at + LightAt.GLOW] = light.glow;
        f32.set(light.glowColour, at + LightAt.GLOW_RED);
        f32[at + LightAt.CONE_X] = light.cone === null ? 1 : Math.cos(light.cone[0]);
        f32[at + LightAt.CONE_Y] = light.cone === null ? 0 : Math.sin(light.cone[0]);
        f32[at + LightAt.CONE_INNER] = light.cone === null ? NOT_A_CONE : Math.cos(light.cone[1]);
        f32[at + LightAt.CONE_OUTER] = light.cone === null ? NOT_A_CONE : Math.cos(Math.max(light.cone[1] - 0.15, 0));
        f32[at + LightAt.FADE] = 1;
        const outline = outlineOf(light);
        u32[FAN_TABLE_AT + i] = vertex;
        for (let k = 0; k < outline.length; k += 2) {
            const next = (k + 2) % outline.length;
            f32.set([light.x, light.y, outline[k], outline[k + 1], outline[next], outline[next + 1]], FANS_AT + vertex * 2);
            vertex += 3;
        }
        u32[FAN_TABLE_AT + LIGHTS.length + i] = vertex - u32[FAN_TABLE_AT + i];
    }
    const seen = new DataPicture(4, 4, { format: DataFormat.R8 });
    seen.pixels.fill(255);
    seen.changed();
    return {
        f32, u32, lightOffset: LIGHTS_AT, lightCount: LIGHTS.length, hasGlow: true,
        fanOffset: FANS_AT, fanFloats: vertex * 2, fanVersion: 1, fanFirstOffset: FAN_TABLE_AT, fanCountOffset: FAN_TABLE_AT + LIGHTS.length,
        shadowOffset: FANS_AT, shadowFloats: 0, shadowFirstOffset: SHADOW_TABLE_AT, shadowCountOffset: SHADOW_TABLE_AT + LIGHTS.length,
        memoryCount: 1, memoryOriginOffset: MEMORY_AT, memoryMask: () => seen,
        viewLeft: 0, viewTop: 0, zoom, focusX: LIGHTS[0].x, focusY: LIGHTS[0].y,
    };
}

/** A soft round picture of one colour, `size` a side, straight. */
function blob(size : number, red : number, green : number, blue : number) : DataPicture {
    const picture = new DataPicture(size, size);
    const middle = size / 2;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const away = Math.hypot(x + 0.5 - middle, y + 0.5 - middle) / middle;
            picture.pixels.set([red, green, blue, Math.round(Math.min(Math.max((1 - away) * 4, 0), 1) * 255)], (y * size + x) * 4);
        }
    }
    picture.changed();
    return picture;
}

const CRATE = blob(24, 190, 120, 60);
const PLANT = blob(28, 70, 160, 80);
const EMBER = blob(10, 255, 140, 40);

/** The room as a game draws its frame, whichever tier it holds: the light first, the room by its looks, the composite, then what's added over it. */
function room(list : DrawList, lighting : Lighting, frame : LightFrame) {
    list.space(Space.WORLD, frame.zoom, 0, 0, frame.zoom, 0, 0);
    lighting.light(list, frame, true);
    for (let y = 0; y < HEIGHT; y += TILE) {
        for (let x = 0; x < WIDTH; x += TILE) list.rect(x, y, TILE, TILE, (x + y) / TILE % 2 === 0 ? FLOOR_LIGHT : FLOOR_DARK);
    }
    for (let w = 0; w < WALLS.length; w += 4) list.rect(WALLS[w], WALLS[w + 1], WALLS[w + 2], WALLS[w + 3], WALL);
    const look = lighting.ids.litLook;
    list.sprite(CRATE, 150, 140, 24, 24).look(look);
    list.sprite(CRATE, 260, 120, 24, 24).look(look);
    list.sprite(PLANT, 330, 230, 28, 28).look(look);
    list.sprite(PLANT, 90, 260, 28, 28).look(look);
    lighting.composite(list, frame);
    list.sprite(EMBER, 115, 105, 10, 10).blend(Blend.ADD);
}

/** The canvases a game's page hands the tiers page, and its grey look. */
export interface LightingTiersOptions {
    /** Drawn by `HdrLighting`. */
    readonly hdrCanvas : HTMLCanvasElement;
    /** Drawn by `LightMap`. */
    readonly lightMapCanvas : HTMLCanvasElement;
    readonly grey : GreyLook;
}

/** Draws the room lit by each tier on its canvas, and says so on `window.lightingTiers`. */
export async function runLightingTiers(options : LightingTiersOptions) {
    const page : TiersPage = { done: false, counts: [], shaderMessages: [], uncapturedErrors: 0 };
    (window as unknown as { lightingTiers : TiersPage }).lightingTiers = page;
    const zoom = devicePixelRatio;
    const falloff = await falloffPicture();
    const tiers : { readonly canvas : HTMLCanvasElement; readonly lighting : Lighting }[] = [
        { canvas: options.hdrCanvas, lighting: new HdrLighting(HDR_TASTE, falloff, IDS) },
        { canvas: options.lightMapCanvas, lighting: new LightMap(LIGHT_MAP_TASTE, { width: Math.round(WIDTH * zoom), height: Math.round(HEIGHT * zoom) }) },
    ];
    for (const { canvas, lighting } of tiers) {
        canvas.width = Math.round(WIDTH * zoom);
        canvas.height = Math.round(HEIGHT * zoom);
        canvas.style.width = `${WIDTH}px`;
        canvas.style.height = `${HEIGHT}px`;
        const gpu = await GpuDevice.create(canvas);
        if (!(gpu instanceof GpuDevice)) throw new Error(`No WebGPU here: ${noGpuReason(gpu)}`);
        const executor = new GpuExecutor(gpu, options.grey);
        lighting.install(executor);
        const list = new DrawList();
        room(list, lighting, lightFrame(zoom));
        executor.play(list, canvas.width, canvas.height);
        page.counts.push(executor.counts);
        page.shaderMessages.push(...await executor.shaderMessages);
        await gpu.device.queue.onSubmittedWorkDone();
        page.uncapturedErrors += gpu.uncapturedErrors;
    }
    page.done = true;
}

/** How a light falls off from its middle, for `HdrLighting`: white, its alpha 1 at the middle to 0 at the rim. */
async function falloffPicture() : Promise<ImageBitmap> {
    const size = 64, middle = size / 2;
    const pixels = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const away = Math.min(Math.hypot(x + 0.5 - middle, y + 0.5 - middle) / middle, 1);
            pixels.set([255, 255, 255, Math.round((1 - away) * (1 - away) * 255)], (y * size + x) * 4);
        }
    }
    return createImageBitmap(new ImageData(pixels, size, size));
}
