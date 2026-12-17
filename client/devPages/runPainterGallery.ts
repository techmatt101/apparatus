/*
 * A game's painters' poses on one page, each in a cell of its own (a dev page), for the eye and for drawShots
 * (`--only painters`). Nothing is played: each cell is a small world of its own, a frame filled by the pose and looked
 * at from its middle, on a plain ground, with the figures it names stood up from the game's sprites, each drawing painted
 * by the game's painter for it and drawn with WebGPU. Then the page says it's done, and where each cell is:
 * `window.gallery`.
 */
import { standListed, standSprite } from '../render/Renderer';
import type { SpriteDraw } from '../render/PaintedFrame';
import type { TextureLookup } from '../render/Texture';
import { rgb } from '../render/draw/colour';
import { DrawList } from '../render/draw/DrawList';
import { Space } from '../render/draw/Space';
import { GpuDevice, noGpuReason } from '../render/gpu/GpuDevice';
import { GpuExecutor, type GpuFrameCounts, type ShaderMessage } from '../render/gpu/GpuExecutor';
import type { GreyLook } from '../render/gpu/GreyLook';
import type { Painters } from '../render/Painters';
import { picturesPaintedHere } from '../paint/picturesPaintedHere';
import type { FrameCore } from '../../contract/frame/FrameCore';
import { type Pose, POSE_X, POSE_Y, PoseFigure, type PosedPart } from '../poses/Pose';

/** One cell, as the page tells the comparison tool: its part, pose and place in CSS pixels. */
interface Cell {
    part : string;
    name : string;
    x : number;
    y : number;
    width : number;
    height : number;
}

/** What the page tells whoever's looking (drawShots reads it). */
interface Gallery {
    done : boolean;
    /** Every part there is, whichever is shown. */
    parts : string[];
    cells : Cell[];
    counts : GpuFrameCounts | null;
    shaderMessages : ShaderMessage[];
    uncapturedErrors : number;
}

/** A cell, as a game's own step draws in it: where it is, and the commands that put the list back in its world. */
export interface PoseCell {
    readonly left : number;
    readonly top : number;
    readonly size : number;
    /** Back to the cell's world space, after drawing in a space of the step's own. */
    inWorld(list : DrawList) : void;
}

export interface PainterGalleryOptions<F extends FrameCore, S> {
    /** The page's canvas. */
    readonly canvas : HTMLCanvasElement;
    /** How a picture drawn with some grey is greyed. */
    readonly grey : GreyLook;
    /** Every part's poses. */
    readonly sets : readonly PosedPart<F, S>[];
    /** Only this part's poses (the page's `?part=`), and only the poses with these words in their names (`?pose=`), if given. */
    readonly part : string | null;
    readonly pose : string | null;
    /** A fresh frame, for a pose to fill. */
    newFrame() : F;
    /** Painters of their own for one cell (a painter's data pictures are copied as the list is played, so each cell has its own). */
    painters() : Painters<F>;
    /** The sprites a cell's frame is drawn with, once the pose has filled it. */
    texturesFor(frame : F) : TextureLookup;
    /** Draws one of the game's own steps (`S`) in the cell. */
    drawStep(list : DrawList, step : S, frame : F, cell : PoseCell) : void;
    /** A drawing's name, for the error when a pose shows one with no painter. */
    drawingName(drawing : number) : string;
}

const WIDTH = 1280, HEIGHT = 720;
/** How many world units across a cell is, unless its pose says. */
const SPAN = 110;
/** A cell looks at this point, a little above the figure's feet. */
const LOOK_X = POSE_X, LOOK_Y = POSE_Y - 16;
const GAP = 2;
const BACKGROUND = rgb(0x2a2a2a);
const GROUND = rgb(0xd7f0cb);

/** The biggest square cells `count` of fit in the page, and how many go across. */
function layout(count : number) : { size : number; columns : number } {
    let best = { size: 0, columns: 1 };
    for (let columns = 1; columns <= count; columns++) {
        const rows = Math.ceil(count / columns);
        const size = Math.floor(Math.min(WIDTH / columns, HEIGHT / rows));
        if (size > best.size) best = { size, columns };
    }
    return best;
}

/** The cell's frame: the pose's records, and a camera on the pose's middle seeing `span` world units across `size` CSS pixels. */
function frameFor<F extends FrameCore, S>(pose : Pose<F, S>, size : number, frame : F) : F {
    const span = pose.span ?? SPAN;
    const camera = frame.camera;
    camera.x = LOOK_X;
    camera.y = LOOK_Y;
    camera.zoom = size / span;
    camera.screenCentreX = size / 2;
    camera.screenCentreY = size / 2;
    camera.left = LOOK_X - span / 2;
    camera.top = LOOK_Y - span / 2;
    camera.right = LOOK_X + span / 2;
    camera.bottom = LOOK_Y + span / 2;
    pose.fill(frame);
    return frame;
}

/** A figure as the renderer stands an entity: on its feet at its point, scaled about them as a game sizes it, and flashing if it is. */
class FigureDraw implements SpriteDraw {
    x = 0;
    y = 0;
    sprite = 0;
    shadowRadius = 0;
    flipX = false;
    scaleX = 1;
    scaleY = 1;
    opacity = 1;
    offsetY = 0;
    raise = 0;
    spin = 0;
    tilt = 0;
    flash = 0;
    blurGhosts = 0;
    blurStep = 0;
    grey = 0;
}

/** Stands a pose's figure as the renderer would: by its parts where its picture has them (a rig). */
function standFigure(list : DrawList, step : PoseFigure, textures : TextureLookup) {
    const texture = textures.texture(step.sprite);
    if (texture === null) return;
    const figure = new FigureDraw();
    figure.x = step.x;
    figure.y = step.y;
    figure.sprite = step.sprite;
    figure.flipX = step.flipped;
    figure.scaleX = figure.scaleY = step.scale;
    // As a game draws a figure smaller than its picture: its feet kept where they were.
    figure.offsetY = -texture.footY * (1 - step.scale);
    figure.flash = step.flash;
    if (texture.listed !== null) standListed(list, figure, texture, texture.listed);
    else standSprite(list, figure, texture);
}

/** One cell's commands: its ground, then what the pose shows in order, each drawing by its painter. */
function drawCell<F extends FrameCore, S>(list : DrawList, pose : Pose<F, S>, left : number, top : number, size : number, painters : Painters<F>,
    options : PainterGalleryOptions<F, S>) {
    const ratio = devicePixelRatio;
    const frame = frameFor(pose, size, options.newFrame());
    const textures = options.texturesFor(frame);
    const camera = frame.camera;
    list.space(Space.SCREEN, ratio, 0, 0, ratio, 0, 0);
    list.rect(left + GAP / 2, top + GAP / 2, size - GAP, size - GAP, GROUND);
    // Kept to its cell: a drawing as big as the world reaches far past it.
    list.clipTo(left, top, size, size);
    const scale = ratio * camera.zoom;
    // The cell's world from the point it looks at, whatever the pose has done to the camera's view.
    const viewLeft = LOOK_X - size / 2 / camera.zoom, viewTop = LOOK_Y - size / 2 / camera.zoom;
    const inWorld = (into : DrawList) => into.space(Space.WORLD, scale, 0, 0, scale, left * ratio - viewLeft * scale, top * ratio - viewTop * scale);
    const cell : PoseCell = { left, top, size, inWorld };
    inWorld(list);
    for (const step of pose.shows) {
        if (step instanceof PoseFigure) {
            standFigure(list, step, textures);
            continue;
        }
        if (typeof step !== 'number') {
            options.drawStep(list, step, frame, cell);
            continue;
        }
        const worldPainter = painters.world.get(step);
        if (worldPainter !== undefined) {
            worldPainter.paint(list, frame, textures);
            continue;
        }
        const onScreen = painters.screen.get(step);
        if (onScreen === undefined) throw new Error(`No painter for ${options.drawingName(step)}`);
        // A screen drawing has the cell for its screen: a space of its own, with nothing pushed, so it may draw a target.
        list.space(Space.SCREEN, ratio, 0, 0, ratio, left * ratio, top * ratio);
        onScreen.paint(list, frame, size, size, textures);
        inWorld(list);
    }
    list.unclip();
}

function label(text : string, x : number, y : number) {
    const element = document.createElement('div');
    element.className = 'label';
    element.textContent = text;
    element.style.left = `${x + GAP}px`;
    element.style.top = `${y + GAP}px`;
    document.body.append(element);
}

/** Draws the poses on the page's canvas, each in a cell, labelled, and says so on `window.gallery`. */
export async function runPainterGallery<F extends FrameCore, S>(options : PainterGalleryOptions<F, S>) {
    const { part, pose: named } = options;
    const sets = options.sets.filter((set) => part === null || set.part === part);
    if (sets.length === 0 && part !== null) throw new Error(`No part ${part}: there are ${options.sets.map((set) => set.part).join(', ')}`);
    const element = options.canvas;
    element.width = Math.round(WIDTH * devicePixelRatio);
    element.height = Math.round(HEIGHT * devicePixelRatio);
    element.style.width = `${WIDTH}px`;
    element.style.height = `${HEIGHT}px`;
    const gpu = await GpuDevice.create(element);
    if (!(gpu instanceof GpuDevice)) throw new Error(`No WebGPU here: ${noGpuReason(gpu)}`);
    const gallery : Gallery = { done: false, parts: options.sets.map((set) => set.part), cells: [], counts: null, shaderMessages: [], uncapturedErrors: 0 };
    (window as unknown as { gallery : Gallery }).gallery = gallery;
    const executor = new GpuExecutor(gpu, options.grey);
    // Every sprite's picture painted here, ready as it's first drawn.
    executor.pictures = picturesPaintedHere(executor);
    // One pose (or a few) on its own, by words of its name: in a cell at the page's corner, where a painter that places
    // something by the screen's own origin puts it in the cell.
    const poses = sets.flatMap((set) => set.poses.map((pose) => ({ part: set.part, pose }))).filter(({ pose }) => named === null || pose.name.includes(named));
    if (poses.length === 0) throw new Error(`No pose named with ${named}`);
    const { size, columns } = layout(poses.length);
    const list = new DrawList();
    list.fill(BACKGROUND);
    for (let k = 0; k < poses.length; k++) {
        const { part: partOf, pose } = poses[k];
        const left = (k % columns) * size, top = Math.floor(k / columns) * size;
        drawCell(list, pose, left, top, size, options.painters(), options);
        label(pose.name, left, top);
        gallery.cells.push({ part: partOf, name: pose.name, x: left, y: top, width: size, height: size });
    }
    executor.play(list, element.width, element.height);
    gallery.counts = executor.counts;
    gallery.shaderMessages = await executor.shaderMessages;
    await gpu.device.queue.onSubmittedWorkDone();
    gallery.uncapturedErrors = gpu.uncapturedErrors;
    gallery.done = true;
}
