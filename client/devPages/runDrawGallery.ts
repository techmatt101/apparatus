/*
 * Every draw-list command and option on one page, drawn with WebGPU (a dev page), for the eye and for drawShots. The
 * list is fixed: the same pixels every time. A tint, a target drawn and used as a sprite and the backdrops are in the
 * strip along the bottom, and the GREY backdrop greys only that strip's colours, the grounds being grey already. A real
 * sprite of the game's stands among the samples. Then the page says it's done: `window.gallery`.
 */
import { context2d, createCanvas } from '../render/canvas2d';
import { Texture } from '../render/Texture';
import { Blend } from '../render/draw/Blend';
import { rgb, rgba } from '../render/draw/colour';
import { DrawList } from '../render/draw/DrawList';
import { DrawTarget } from '../render/draw/DrawTarget';
import { Effect } from '../render/draw/Effect';
import { Space } from '../render/draw/Space';
import { GpuDevice, noGpuReason } from '../render/gpu/GpuDevice';
import { GpuExecutor, type GpuFrameCounts, type ShaderMessage } from '../render/gpu/GpuExecutor';
import type { GreyLook } from '../render/gpu/GreyLook';
import { picturesPaintedHere } from '../paint/picturesPaintedHere';

/** What the page tells whoever's looking (tools/drawShots reads it). */
interface Gallery {
    done : boolean;
    counts : GpuFrameCounts | null;
    shaderMessages : ShaderMessage[];
    uncapturedErrors : number;
    /** Where a canvas copied to the GPU and painted blue straight after is drawn (x, y, CSS pixels): red if the copy took the canvas as it was when asked. */
    snapshot : number[];
}

const WIDTH = 1280, HEIGHT = 720;
const LIGHT = rgb(0xe6e6e6), DARK = rgb(0x3a3a3a);
const STRIP_TOP = 640;
const CELL = 70;
/** Where the snapshot's square is drawn. */
const SNAPSHOT_AT = [600, 600];

/** A soft-edged picture on a see-through ground, as a sprite is: a blob with a gradient, an outline and eyes. */
function blob() : HTMLCanvasElement {
    const canvas = createCanvas(64, 80);
    const ctx = context2d(canvas);
    const shade = ctx.createRadialGradient(26, 30, 4, 32, 44, 36);
    shade.addColorStop(0, '#ffd1e8');
    shade.addColorStop(0.8, '#e0508a');
    shade.addColorStop(1, 'rgba(160, 40, 90, 0)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(32, 44, 28, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5a1f3c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(32, 44, 23, 29, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(24, 36, 6, 0, Math.PI * 2);
    ctx.arc(40, 36, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#20304a';
    ctx.beginPath();
    ctx.arc(25, 37, 3, 0, Math.PI * 2);
    ctx.arc(41, 37, 3, 0, Math.PI * 2);
    ctx.fill();
    return canvas;
}

/** An opaque picture in four coloured quarters with a checker in each, for crops. */
function quarters() : HTMLCanvasElement {
    const canvas = createCanvas(64, 64);
    const ctx = context2d(canvas);
    const colours = ['#e04848', '#48a0e0', '#58c058', '#e0c048'];
    for (let q = 0; q < 4; q++) {
        const left = (q % 2) * 32, top = Math.floor(q / 2) * 32;
        ctx.fillStyle = colours[q];
        ctx.fillRect(left, top, 32, 32);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        for (let k = 0; k < 16; k++) if ((k + Math.floor(k / 4)) % 2 === 0) ctx.fillRect(left + (k % 4) * 8, top + Math.floor(k / 4) * 8, 8, 8);
    }
    return canvas;
}

/** A plain red square, painted blue straight after it's drawn (see `snapshotKept`). */
function redSquare() : HTMLCanvasElement {
    const canvas = createCanvas(16, 16);
    const ctx = context2d(canvas);
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 16, 16);
    return canvas;
}

const BLOB = new Texture(blob(), 32, 40, 0);
const QUARTERS = new Texture(quarters(), 32, 32, 0);
const SNAPSHOT_CANVAS = redSquare();
const SNAPSHOT = new Texture(SNAPSHOT_CANVAS, 16, 16, 0);
const LIGHT_MAP = new DrawTarget(64, 32, rgb(0x202040));

/** The shapes, a cell each from (x, y): each with and without its options. */
function shapes(list : DrawList, x : number, y : number) {
    const at = (k : number) => x + CELL * (k % 9) + CELL / 2;
    const row = (k : number) => y + Math.floor(k / 9) * CELL + CELL / 2;
    let k = 0;
    list.disc(at(k), row(k++), 24, rgb(0xe05050));
    list.disc(at(k), row(k++), 22, rgba(0x50a0e0, 0.7)).outline(4, rgb(0x203060));
    list.disc(at(k), row(k++), 26, rgba(0xffc040, 0.9)).fadeTo(rgba(0xff4080, 0.1));
    list.ellipse(at(k), row(k++), 28, 14, rgb(0x60c060), 0.5);
    list.ellipse(at(k), row(k++), 26, 16, rgba(0xa060e0, 0.6), -0.3).outline(3, rgb(0x402060));
    list.ring(at(k), row(k++), 22, 5, rgb(0x2080c0));
    list.ring(at(k), row(k++), 24, 4, rgb(0xd04080)).dash(8, 5, 3);
    list.arc(at(k), row(k++), 22, 6, -Math.PI / 2, 0.3, rgb(0x40a040));
    list.arc(at(k), row(k++), 22, 8, 0.4, 0.8, rgba(0xe08020, 0.8));
    list.wedge(at(k), row(k++), 30, -Math.PI / 2, 0.6, rgb(0x8050c0));
    list.wedge(at(k), row(k++), 30, 0.3, 0.9, rgba(0xff7896, 0.6)).fadeTo(rgba(0xff7896, 0));
    list.bar(at(k) - 28, row(k++) - 7, 56, 14, 7, 0.6, rgb(0x50c050), rgba(0x000000, 0.35));
    list.bar(at(k) - 28, row(k++) - 9, 56, 18, 5, 0.25, rgb(0xe05050), rgb(0xffffff)).outline(2, rgb(0x303030));
    list.rect(at(k) - 24, row(k++) - 16, 48, 32, rgb(0x4080e0));
    list.rect(at(k) - 22, row(k++) - 14, 44.5, 28.5, rgba(0xe0e040, 0.8)).outline(3, rgb(0x806000));
    list.capsule(at(k) - 22, row(k) + 10, at(k) + 20, row(k++) - 12, 9, rgb(0x30a0a0));
    list.glow(at(k), row(k++), 30, rgba(0xffffff, 0.95), rgba(0xffd080, 0)).from(0.3);
    list.glow(at(k), row(k++), 30, rgb(0xff4040), rgba(0x4040ff, 0)).middle(0.5, rgba(0x40ff40, 0.8));
}

/** Sprites from (x, y): plain, turned, scaled, flipped, cropped, faded, greyed, a real sprite of the game's. */
function pictures(list : DrawList, x : number, y : number, sample : () => Texture) {
    const bubu = sample();
    let left = x + 10;
    const next = (width : number) => {
        const at = left;
        left += width;
        return at;
    };
    list.sprite(BLOB, next(44), y, 32, 40);
    list.sprite(BLOB, next(50), y, 32, 40).turn(0.5);
    list.sprite(BLOB, next(70), y - 10, 48, 60);
    list.sprite(BLOB, next(44), y, 32, 40).scale(0.6, 1.2);
    list.sprite(BLOB, next(44), y, 32, 40).flip();
    list.sprite(QUARTERS, next(44), y, 32, 32);
    list.sprite(QUARTERS, next(44), y, 16, 32).crop(0.5, 0, 0.5, 1);
    list.sprite(QUARTERS, next(60), y, 48, 48).crop(0.25, 0.25, 0.5, 0.5);
    list.sprite(BLOB, next(44), y, 32, 40).alpha(0.5);
    list.sprite(BLOB, next(44), y, 32, 40).grey(0.5);
    list.sprite(BLOB, next(44), y, 32, 40).grey(1);
    list.sprite(bubu, next(bubu.width + 10), y - 10, bubu.width, bubu.height);
    list.sprite(bubu, next(bubu.width + 10), y - 10, bubu.width, bubu.height).grey(1).alpha(0.8);
}

/** Each blend, a sprite and a disc, from (x, y). */
function blends(list : DrawList, x : number, y : number) {
    const each = [Blend.NORMAL, Blend.ADD, Blend.MULTIPLY, Blend.SCREEN];
    for (let k = 0; k < each.length; k++) {
        list.sprite(QUARTERS, x + k * 70, y, 32, 32).blend(each[k]).alpha(0.8);
        list.disc(x + k * 70 + 50, y + 16, 14, rgba(0x60a0ff, 0.7)).blend(each[k]);
    }
}

/** Sprites stood on their feet from (x, footLine): turned about a pivot, scaled, mirrored, greyed, a flash added. */
function stood(list : DrawList, x : number, footLine : number, sample : () => Texture) {
    const bubu = sample();
    list.stood(BLOB, x, footLine, 0, 20, 1, 1);
    list.stood(BLOB, x + 50, footLine, 0.4, 20, 1, 1);
    list.stood(BLOB, x + 100, footLine, -0.3, 0, -1.2, 0.8);
    list.stood(bubu, x + 160, footLine, 0, bubu.height / 2, 1, 1);
    list.stood(bubu, x + 220, footLine, 0.2, bubu.height / 2, -1, 1).grey(0.6);
    list.stood(bubu, x + 280, footLine, 0, bubu.height / 2, 1, 1).alpha(0.45);
    list.stood(bubu, x + 280, footLine, 0, bubu.height / 2, 1, 1).alpha(0.6).blend(Blend.ADD);
}

/** Pushes nested: a turned frame with a scaled one inside, shapes and sprites in each. */
function nested(list : DrawList, x : number, y : number) {
    list.pushAt(x, y, 0.4);
    list.rect(-30, -20, 60, 40, rgba(0x80c0ff, 0.6));
    list.sprite(BLOB, -16, -20, 32, 40);
    list.pushAt(70, 0, -0.8, 1.5, 0.75);
    list.disc(0, 0, 12, rgb(0xff8040)).outline(2, rgb(0x402000));
    list.sprite(QUARTERS, 10, -16, 32, 32).turn(0.3);
    list.pop();
    list.pop();
}

/** A sight cone and lines along points, from (x, y). */
function fansAndRibbons(list : DrawList, x : number, y : number) {
    const rays : number[] = [];
    for (let k = 0; k <= 12; k++) {
        const angle = -0.7 + k * 1.4 / 12;
        const reach = 90 - (k === 5 || k === 6 ? 40 : 0);
        rays.push(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
    list.fan(x, y, 90, rays, rgba(0xffd060, 0.6), rgba(0xffd060, 0));
    const zigzag = [x + 120, y - 30, x + 150, y + 20, x + 180, y - 20, x + 220, y + 30, x + 260, y + 25];
    list.ribbon(zigzag, 8, rgb(0x8040c0));
    const curve : number[] = [];
    for (let k = 0; k <= 24; k++) curve.push(x + 290 + k * 6, y + Math.sin(k / 4) * 22);
    list.ribbon(curve, 3, rgb(0xd04040));
    list.ribbon([x + 450, y - 30, x + 480, y + 30], 14, rgba(0x2080e0, 0.5));
}

/** Along the bottom: tints, a target drawn and used as a sprite, the frame's colours there for the backdrop to grey, and the other backdrops. */
function strip(list : DrawList) {
    list.target(LIGHT_MAP);
    list.disc(16, 16, 14, rgb(0xffe080));
    list.glow(44, 14, 16, rgb(0xffffff), rgba(0x80a0ff, 0));
    list.endTarget();
    list.space(Space.SCREEN, devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    list.rect(10, STRIP_TOP + 10, 300, 60, rgb(0xe05070));
    list.rect(320, STRIP_TOP + 10, 300, 60, rgb(0x50c070));
    list.sprite(BLOB, 20, STRIP_TOP + 15, 32, 40).tint(rgba(0x2060ff, 0.6));
    list.stood(BLOB, 90, STRIP_TOP + 60, 0, 20, 1, 1).tint(rgba(0xffffff, 1));
    list.sprite(LIGHT_MAP, 140, STRIP_TOP + 15, 128, 64);
    list.sprite(LIGHT_MAP, 280, STRIP_TOP + 15, 128, 64).blend(Blend.MULTIPLY);
    list.ellipse(700, STRIP_TOP + 40, 40, 20, rgba(0x000000, 0)).outline(4, rgb(0xe0a020)).dash(10, 6, -4);
    list.ellipse(800, STRIP_TOP + 40, 30, 14, rgba(0x2060ff, 0.3), 0.4).outline(3, rgb(0x2060ff)).dash(8, 6);
    // No tint: the grey grounds stay as they are, only the strip's colours drain, as far as the box it's kept to (the dashed ellipses stay coloured).
    list.backdrop(Effect.GREY, 0.85, 0, 0, 0, rgba(0x6070a0, 0)).within(0, STRIP_TOP, 520, HEIGHT - STRIP_TOP);
    // A strip tapering to a tip, ragged; a rect turned about its middle; a picture on one side of a slanted line.
    list.strip([862, STRIP_TOP + 10, 884, STRIP_TOP + 12, 866, STRIP_TOP + 40, 880, STRIP_TOP + 38, 872, STRIP_TOP + 70, 872, STRIP_TOP + 70], rgb(0x16040a));
    list.rect(900, STRIP_TOP + 30, 40, 14, rgb(0x2060ff), 0.5);
    list.sideOf(BLOB, [950, STRIP_TOP + 10, 990, STRIP_TOP + 70], 0.83, -0.55, 200, 950, STRIP_TOP + 15, 40, 50);
    // Something to tear, then the frame torn down a jagged line inside its box, the halves pulled apart with the gap's colour between.
    list.rect(1000, STRIP_TOP + 5, 120, 70, rgb(0x50c070));
    list.disc(1060, STRIP_TOP + 40, 24, rgb(0xe05070));
    list.backdrop(Effect.TEAR, 0, 0, 0, 0, rgb(0x0b0207)).within(1000, STRIP_TOP, 120, HEIGHT - STRIP_TOP);
    const tear = [1062, STRIP_TOP - 400, 1062, STRIP_TOP, 1056, STRIP_TOP + 20, 1066, STRIP_TOP + 40, 1058, STRIP_TOP + 60, 1062, HEIGHT + 400];
    list.tornHalf(tear, -1, 0, 6.5, 500);
    list.tornHalf(tear, 1, 0, 6.5, 500);
    // The frame seen twice in a box: the copy moved and faded over it.
    list.disc(1180, STRIP_TOP + 40, 20, rgb(0xe0a020));
    list.backdrop(Effect.DOUBLE, 9, 4, 0.4, 0).within(1140, STRIP_TOP, 140, HEIGHT - STRIP_TOP);
}

function build(list : DrawList, sample : () => Texture) {
    list.fill(LIGHT);
    strip(list);
    list.space(Space.SCREEN, devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    list.rect(WIDTH / 2, 0, WIDTH / 2, STRIP_TOP, DARK);
    for (const ground of [0, WIDTH / 2]) {
        shapes(list, ground, 0);
        pictures(list, ground, 160, sample);
        blends(list, ground + 10, 240);
        stood(list, ground + 330, 300, sample);
        nested(list, ground + 60, 380);
        fansAndRibbons(list, ground + 150, 520);
    }
    list.sprite(SNAPSHOT, SNAPSHOT_AT[0], SNAPSHOT_AT[1], 16, 16);
}

/** What a game hands the draw gallery: the page's canvas, its grey look, and a real sprite of its own to draw among the samples. */
export interface DrawGalleryOptions {
    readonly canvas : HTMLCanvasElement;
    readonly grey : GreyLook;
    readonly sample : () => Texture;
}

/** Draws every command and option on the page's canvas, and says so on `window.gallery`. */
export async function runDrawGallery(options : DrawGalleryOptions) {
    const element = options.canvas;
    element.width = Math.round(WIDTH * devicePixelRatio);
    element.height = Math.round(HEIGHT * devicePixelRatio);
    element.style.width = `${WIDTH}px`;
    element.style.height = `${HEIGHT}px`;
    const gpu = await GpuDevice.create(element);
    if (!(gpu instanceof GpuDevice)) throw new Error(`No WebGPU here: ${noGpuReason(gpu)}`);
    const gallery : Gallery = { done: false, counts: null, shaderMessages: [], uncapturedErrors: 0, snapshot: [SNAPSHOT_AT[0] + 8, SNAPSHOT_AT[1] + 8] };
    (window as unknown as { gallery : Gallery }).gallery = gallery;
    const executor = new GpuExecutor(gpu, options.grey);
    // Every sprite's picture painted here, ready as it's first drawn.
    executor.pictures = picturesPaintedHere(executor);
    const list = new DrawList();
    build(list, options.sample);
    executor.play(list, element.width, element.height);
    // Painted over straight after it was copied: the GPU's copy should be the red it was.
    const ctx = context2d(SNAPSHOT_CANVAS);
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(0, 0, 16, 16);
    gallery.counts = executor.counts;
    gallery.shaderMessages = await executor.shaderMessages;
    await gpu.device.queue.onSubmittedWorkDone();
    gallery.uncapturedErrors = gpu.uncapturedErrors;
    gallery.done = true;
}
