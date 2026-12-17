/** Canvases handed back with releaseCanvas, by size, waiting to be used again. */
const spareCanvases = new Map<string, HTMLCanvasElement[]>();
/** Every canvas waiting in spareCanvases, so one handed back twice is only ever handed out once. */
const waiting = new WeakSet<HTMLCanvasElement>();
/**
 * How many spare canvases of one size are kept, and how many bytes of them (four a pixel): any more are emptied so their
 * memory goes straight back. One is always kept, however big, so a big picture painted again and again (a floor, in
 * the paint worker) reuses its canvas; twelve 7 MB floor canvases once sat spare on a phone's page.
 */
export const MAX_SPARE_PER_SIZE = 12;
export const MAX_SPARE_BYTES_PER_SIZE = 2 * 1024 * 1024;
/**
 * How many bytes of spare canvases are kept in all, whatever their sizes: past it, a canvas handed back is emptied. The
 * paint worker hands back the canvas of every sprite once it has sent it, in hundreds of sizes, and keeping one of each
 * would pile up as surely as keeping the pictures did.
 */
export const MAX_SPARE_BYTES = 16 * 1024 * 1024;
/** The bytes of every spare canvas waiting in the pool, as each was handed back. */
let spareBytes = 0;

const sizeKey = (width : number, height : number) => `${width}x${height}`;

/** Whether every canvas is an `OffscreenCanvas`, even on a page (`paintOffscreen`). */
let isOffscreenAlways = false;

/**
 * Makes every canvas from now on an `OffscreenCanvas`, as in a worker, even on a page: for the paint check, which
 * compares the page's painting with the paint worker's. Chrome paints a see-through fill inside a clip a little
 * differently on a canvas element than on an `OffscreenCanvas` (a door's shaded leaf, by one in a few pixels), and
 * identically on an `OffscreenCanvas` on the page or in a worker.
 */
export function paintOffscreen() {
    isOffscreenAlways = true;
}

/** A blank canvas of this size: one handed back with releaseCanvas if there is one, otherwise new. */
export function createCanvas(width : number, height : number) : HTMLCanvasElement {
    const w = Math.ceil(width), h = Math.ceil(height);
    const spare = spareCanvases.get(sizeKey(w, h))?.pop();
    if (spare !== undefined) {
        waiting.delete(spare);
        spareBytes -= w * h * 4;
        // Setting the size wipes the canvas and puts its context back as new. Both, in case
        // something resized it after handing it back.
        spare.width = w;
        spare.height = h;
        return spare;
    }
    if (isOffscreenAlways || typeof document === 'undefined') return offscreenCanvas(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
}

/**
 * A canvas where there is no page (a worker): an `OffscreenCanvas`, handed out as the `HTMLCanvasElement` the art takes.
 * The one cast that lets the art run off the page unchanged: an `OffscreenCanvas` has the size, `getContext` and
 * everything else the art and the pool use of a canvas, and its 2D context everything the art's 900-odd
 * `CanvasRenderingContext2D`s use. What it lacks (`toDataURL`, being put in the page) only the page's code asks for.
 */
function offscreenCanvas(width : number, height : number) : HTMLCanvasElement {
    return new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement;
}

/**
 * Hands back a canvas nothing draws or reads any more, to be reused by the next createCanvas of
 * its size. Big canvases made and dropped as the world streams in and out otherwise pile up until
 * the browser gets round to collecting them, which phones run out of memory waiting for.
 */
export function releaseCanvas(canvas : HTMLCanvasElement) {
    if (waiting.has(canvas)) return;
    const { width, height } = canvas;
    // An empty canvas has no memory worth keeping (and is what one emptied below looks like if it's handed back again).
    if (width <= 0 || height <= 0) return;
    const key = sizeKey(width, height);
    let spares = spareCanvases.get(key);
    if (spares === undefined) {
        spares = [];
        spareCanvases.set(key, spares);
    }
    const bytes = width * height * 4;
    if (spares.length >= MAX_SPARE_PER_SIZE || (spares.length > 0 && (spares.length + 1) * bytes > MAX_SPARE_BYTES_PER_SIZE) || spareBytes + bytes > MAX_SPARE_BYTES) {
        canvas.width = 0;
        canvas.height = 0;
        return;
    }
    spares.push(canvas);
    waiting.add(canvas);
    spareBytes += bytes;
}

/** The bytes of every spare canvas waiting in the pool (four a pixel): memory still held, though nothing draws it. */
export function spareCanvasBytes() : number {
    return spareBytes;
}

/**
 * How every picture's canvas is asked for its context: kept in the CPU's memory and painted there and then
 * (`willReadFrequently`), not on the GPU. A picture is painted once and copied to the GPU's own texture, and a sprite's
 * is read back to find where it stands (`spriteBase`); from a canvas the browser keeps on the GPU, a phone takes 5 to
 * 120 ms to read a sprite back (a frozen frame the first time each kind of sprite is seen) and paints a floor picture's
 * pieces only when it's copied, all at once and where no one can time them. Kept here, a piece costs what it's seen to
 * cost as it's painted, and reading and copying are plain copies of memory. A canvas's first context decides this for
 * good, so every place that asks a picture for its context asks with this.
 */
export const PICTURE_CONTEXT : CanvasRenderingContext2DSettings = { willReadFrequently: true };

export function context2d(canvas : HTMLCanvasElement) : CanvasRenderingContext2D {
    const ctx = canvas.getContext('2d', PICTURE_CONTEXT);
    if (ctx === null) {
        throw new Error('2D canvas context is not supported');
    }
    return ctx;
}

/** A part of an image (`x`, `y`, `width` by `height` of its pixels) on a canvas of its own, pixel for pixel: an image file's frame. */
export function canvasOfPart(image : CanvasImageSource, x : number, y : number, width : number, height : number) : HTMLCanvasElement {
    const canvas = createCanvas(width, height);
    context2d(canvas).drawImage(image, x, y, width, height, 0, 0, width, height);
    return canvas;
}

/**
 * Has the browser paint what's been asked of a picture so far, now. A browser only notes down what's drawn on a canvas
 * and paints it when the picture is first wanted (read, copied, or shown): a floor picture painted a piece at a time
 * would be noted down a piece at a time and painted all at once, as it's copied to the GPU. Reading a pixel back makes
 * it paint, so a piece of a floor painted in a slice of the paint worker's costs its time there, where it's timed (`PaintService`).
 */
export function settle(canvas : HTMLCanvasElement) {
    context2d(canvas).getImageData(0, 0, 1, 1);
}

export function roundedRect(ctx : CanvasRenderingContext2D, x : number, y : number, width : number, height : number, radius : number) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

export function heartPath(ctx : CanvasRenderingContext2D, x : number, y : number, size : number) {
    const s = size / 32;
    ctx.beginPath();
    ctx.moveTo(x, y - 6 * s);
    ctx.bezierCurveTo(x + 1 * s, y - 14 * s, x + 16 * s, y - 14 * s, x + 16 * s, y - 4 * s);
    ctx.bezierCurveTo(x + 16 * s, y + 4 * s, x + 6 * s, y + 10 * s, x, y + 16 * s);
    ctx.bezierCurveTo(x - 6 * s, y + 10 * s, x - 16 * s, y + 4 * s, x - 16 * s, y - 4 * s);
    ctx.bezierCurveTo(x - 16 * s, y - 14 * s, x - 1 * s, y - 14 * s, x, y - 6 * s);
    ctx.closePath();
}

export function ellipse(ctx : CanvasRenderingContext2D, x : number, y : number, radiusX : number, radiusY : number) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(radiusX, 0), Math.max(radiusY, 0), 0, 0, Math.PI * 2);
}

/** Set well above any size a browser might refuse to go under. */
const SAFE_FONT_SIZE = 48;
const FONT_SIZE = /(\d*\.?\d+)px/;

/**
 * Fills text in a small font (given as a CSS font, e.g. `bold 4px sans-serif`) at just that size.
 * Browsers can be set never to draw text smaller than some size, canvas text included (Chrome does
 * it by default in some languages, at 12px), which makes a 4px label on a sprite come out three
 * times too big. So the text is set big and scaled down to the size asked for. Alignment, baseline
 * and colour are the context's own, as with `fillText`.
 */
export function tinyText(ctx : CanvasRenderingContext2D, text : string, x : number, y : number, font : string) {
    const size = Number(FONT_SIZE.exec(font)?.[1] ?? SAFE_FONT_SIZE);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / SAFE_FONT_SIZE, size / SAFE_FONT_SIZE);
    ctx.font = font.replace(FONT_SIZE, `${SAFE_FONT_SIZE}px`);
    ctx.fillText(text, 0, 0);
    ctx.restore();
}
