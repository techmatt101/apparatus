import { sprite } from '../render/spriteCache';
import type { Texture, TextureLookup } from '../render/Texture';

export interface RecordedCall {
    method : string;
    args : unknown[];
}

export function recordingContext() {
    const calls : RecordedCall[] = [];
    const record = (method : string) => (...args : unknown[]) => {
        calls.push({ method, args });
    };
    const context = {
        fillStyle: '',
        globalCompositeOperation: 'source-over',
        imageSmoothingEnabled: true,
        globalAlpha: 1,
        clearRect: record('clearRect'),
        fillRect: record('fillRect'),
        drawImage: record('drawImage'),
        save: record('save'),
        restore: record('restore'),
        rotate: record('rotate'),
        scale: record('scale'),
        translate: record('translate'),
        setTransform: record('setTransform'),
        beginPath: record('beginPath'),
        moveTo: record('moveTo'),
        lineTo: record('lineTo'),
        fill: record('fill'),
        arc: record('arc'),
        clip: record('clip'),
        closePath: record('closePath'),
        putImageData: record('putImageData'),
        getImageData: (x : number, y : number, width : number, height : number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
        createImageData: (width : number, height : number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
        createRadialGradient: () => ({ addColorStop() {} }),
        createLinearGradient: () => ({ addColorStop() {} }),
        createPattern: () => ({}),
        measureText: (text : string) => ({ width: text.length * 8 }),
    };
    const count = (method : string) => {
        let total = 0;
        for (let i = 0; i < calls.length; i++) {
            if (calls[i].method === method) total++;
        }
        return total;
    };
    const anyMethod = new Proxy(context, {
        get: (target, property) => property in target ? target[property as keyof typeof target] : record(String(property)),
    });
    return { context : anyMethod as unknown as CanvasRenderingContext2D, calls, count };
}

export class FakeCanvasElement {
    width = 0;
    height = 0;

    getContext() {
        return recordingContext().context;
    }
}

export const fakeDocument = {
    createElement: () => new FakeCanvasElement(),
};

/** A canvas transform: a point (x, y) is drawn at (a x + c y + e, b x + d y + f). */
export type Matrix = readonly [a : number, b : number, c : number, d : number, e : number, f : number];

/** One thing a tracking context put on its canvas, with everything that decides where and how. */
export interface Painted {
    /** `drawImage`, `fill` or `fillRect`. */
    readonly method : string;
    readonly matrix : Matrix;
    readonly alpha : number;
    readonly blend : string;
    /** The fill style as a string: a colour as it was set, a gradient as how it was made. */
    readonly fill : string;
    /** drawImage: the image's label (see TrackingCanvas), the part of it drawn and where, each [x, y, width, height]. */
    readonly image? : string;
    readonly source? : readonly number[];
    readonly dest? : readonly number[];
    /** fillRect: [x, y, width, height]. */
    readonly rect? : readonly number[];
    /** fill: the path filled, one entry per call that made it (`ellipse(…)`, `arc(…)`...). */
    readonly path? : readonly string[];
}

/** -0 as 0, so a sign that can't move a pixel never makes a difference. */
const unsigned = (value : number) => (Object.is(value, -0) ? 0 : value);
const numbers = (values : readonly unknown[]) => values.map((value) => (typeof value === 'number' ? unsigned(value) : value));

/** A painted thing on one line, every number in full: equal lines are bit for bit the same paint. */
export function describePainted(painted : Painted) : string {
    const parts = [painted.method];
    if (painted.image !== undefined) parts.push(`${painted.image} [${painted.source!.join(', ')}] -> [${painted.dest!.join(', ')}]`);
    if (painted.rect !== undefined) parts.push(`[${painted.rect.join(', ')}]`);
    if (painted.path !== undefined) parts.push(painted.path.join(' '));
    parts.push(`matrix [${painted.matrix.join(', ')}]`);
    if (painted.alpha !== 1) parts.push(`alpha ${painted.alpha}`);
    if (painted.blend !== 'source-over') parts.push(`blend ${painted.blend}`);
    if (painted.method !== 'drawImage') parts.push(`fill ${painted.fill}`);
    return parts.join(' ');
}

interface TrackedState {
    matrix : [number, number, number, number, number, number];
    globalAlpha : number;
    globalCompositeOperation : string;
    fillStyle : unknown;
    strokeStyle : unknown;
}

class FakeGradient {
    readonly #made : string;
    readonly #stops : string[] = [];

    constructor(made : string) {
        this.#made = made;
    }

    addColorStop(offset : number, colour : string) {
        this.#stops.push(`${unsigned(offset)} ${colour}`);
    }

    toString() {
        return `${this.#made}{${this.#stops.join('; ')}}`;
    }
}

/** What a canvas image is called in what was painted: a TrackingCanvas's label, or its size. */
function labelOf(image : unknown) : string {
    if (image instanceof TrackingCanvas) return image.label;
    const { width, height } = image as { width : number; height : number };
    return `${width}x${height}`;
}

function sizeOf(image : unknown) : [number, number] {
    const { width, height } = image as { width : number; height : number };
    return [width, height];
}

/**
 * A context that keeps what a real one does about where things land: its transform (as a matrix,
 * worked in doubles as DOMMatrix does), alpha, blend and fill style, saved and restored on a stack.
 * Every drawImage, fill and fillRect is kept in `painted` with all of that as it was then. Anything
 * else it's asked to do is done as nothing. `pixels` (if given) is what getImageData reads.
 */
export function trackingContext(pixels? : () => { data : Uint8ClampedArray; width : number }) {
    const painted : Painted[] = [];
    let path : string[] = [];
    const stack : TrackedState[] = [];
    const state : TrackedState = {
        matrix: [1, 0, 0, 1, 0, 0],
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        fillStyle: '#000000',
        strokeStyle: '#000000',
    };
    const snapshot = (method : string) => ({
        method,
        matrix: state.matrix.map(unsigned) as unknown as Matrix,
        alpha: unsigned(state.globalAlpha),
        blend: state.globalCompositeOperation,
        fill: String(state.fillStyle),
    });
    const multiply = (a2 : number, b2 : number, c2 : number, d2 : number, e2 : number, f2 : number) => {
        const [a, b, c, d, e, f] = state.matrix;
        state.matrix = [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
    };
    const addToPath = (op : string) => (...args : unknown[]) => {
        path.push(`${op}(${numbers(args).join(', ')})`);
    };
    const methods = {
        save() {
            stack.push({ ...state, matrix: [...state.matrix] });
        },
        restore() {
            const saved = stack.pop();
            if (saved !== undefined) Object.assign(state, saved);
        },
        translate(x : number, y : number) {
            const m = state.matrix;
            m[4] = m[0] * x + m[2] * y + m[4];
            m[5] = m[1] * x + m[3] * y + m[5];
        },
        scale(x : number, y : number) {
            const m = state.matrix;
            m[0] *= x;
            m[1] *= x;
            m[2] *= y;
            m[3] *= y;
        },
        rotate(angle : number) {
            const [a, b, c, d] = state.matrix;
            const cos = Math.cos(angle), sin = Math.sin(angle);
            state.matrix[0] = a * cos + c * sin;
            state.matrix[1] = b * cos + d * sin;
            state.matrix[2] = c * cos - a * sin;
            state.matrix[3] = d * cos - b * sin;
        },
        transform: multiply,
        setTransform(a : number | { a : number; b : number; c : number; d : number; e : number; f : number }, b = 0, c = 0, d = 1, e = 0, f = 0) {
            state.matrix = typeof a === 'number' ? [a, b, c, d, e, f] : [a.a, a.b, a.c, a.d, a.e, a.f];
        },
        resetTransform() {
            state.matrix = [1, 0, 0, 1, 0, 0];
        },
        getTransform() {
            const [a, b, c, d, e, f] = state.matrix;
            return { a, b, c, d, e, f };
        },
        beginPath() {
            path = [];
        },
        moveTo: addToPath('moveTo'),
        lineTo: addToPath('lineTo'),
        arc: addToPath('arc'),
        ellipse: addToPath('ellipse'),
        rect: addToPath('rect'),
        quadraticCurveTo: addToPath('quadraticCurveTo'),
        bezierCurveTo: addToPath('bezierCurveTo'),
        closePath: addToPath('closePath'),
        fill() {
            painted.push({ ...snapshot('fill'), path: [...path] });
        },
        fillRect(x : number, y : number, width : number, height : number) {
            painted.push({ ...snapshot('fillRect'), rect: numbers([x, y, width, height]) as number[] });
        },
        drawImage(image : unknown, ...args : number[]) {
            const [width, height] = sizeOf(image);
            const source = args.length === 8 ? args.slice(0, 4) : [0, 0, width, height];
            const dest = args.length === 8 ? args.slice(4) : args.length === 4 ? args : [args[0], args[1], width, height];
            painted.push({ ...snapshot('drawImage'), image: labelOf(image), source: numbers(source) as number[], dest: numbers(dest) as number[] });
        },
        getImageData(x : number, y : number, width : number, height : number) {
            const data = new Uint8ClampedArray(width * height * 4);
            const from = pixels?.();
            if (from !== undefined) {
                for (let row = 0; row < height; row++) {
                    const start = ((y + row) * from.width + x) * 4;
                    data.set(from.data.subarray(start, start + width * 4), row * width * 4);
                }
            }
            return { data, width, height };
        },
        createImageData: (width : number, height : number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
        createRadialGradient: (...args : number[]) => new FakeGradient(`radial(${numbers(args).join(', ')})`),
        createLinearGradient: (...args : number[]) => new FakeGradient(`linear(${numbers(args).join(', ')})`),
        createPattern: () => ({}),
        measureText: (text : string) => ({ width: text.length * 8 }),
    };
    const stateKeys = new Set<string | symbol>(['globalAlpha', 'globalCompositeOperation', 'fillStyle', 'strokeStyle']);
    const others : Record<string | symbol, unknown> = {};
    const nothing = () => {};
    const context = new Proxy(methods, {
        get: (target, property) => {
            if (stateKeys.has(property)) return state[property as keyof TrackedState];
            if (property in target) return target[property as keyof typeof target];
            if (property in others) return others[property];
            return nothing;
        },
        set: (_target, property, value) => {
            if (stateKeys.has(property)) (state as unknown as Record<string | symbol, unknown>)[property] = value;
            else others[property] = value;
            return true;
        },
    });
    /** Every painted thing so far on one line each, and forgets them. */
    const take = () => painted.splice(0).map(describePainted);
    return { context: context as unknown as CanvasRenderingContext2D, painted, take };
}

let canvasesMade = 0;

/**
 * A canvas with one context for good (a tracking one) and pixels of its own, all clear until set
 * with `setAlpha`: what it's painted with draws nothing on them, but getImageData reads them, so
 * something that measures a sprite's pixels measures what a test put there. Resizing clears them.
 */
export class TrackingCanvas {
    /** What it's called in a drawImage that draws it. */
    label = `canvas ${++canvasesMade}`;
    #width = 0;
    #height = 0;
    #pixels = new Uint8ClampedArray(0);
    readonly #tracking = trackingContext(() => ({ data: this.#pixels, width: this.#width }));

    get width() {
        return this.#width;
    }

    set width(width : number) {
        this.#width = width;
        this.#pixels = new Uint8ClampedArray(this.#width * this.#height * 4);
    }

    get height() {
        return this.#height;
    }

    set height(height : number) {
        this.#height = height;
        this.#pixels = new Uint8ClampedArray(this.#width * this.#height * 4);
    }

    /** What has been painted on it. */
    get painted() {
        return this.#tracking.painted;
    }

    getContext() {
        return this.#tracking.context;
    }

    /** Sets the alpha of every pixel in a rectangle (canvas pixels). */
    setAlpha(x : number, y : number, width : number, height : number, alpha : number) {
        for (let row = y; row < y + height; row++) {
            for (let column = x; column < x + width; column++) {
                this.#pixels[(row * this.#width + column) * 4 + 3] = alpha;
            }
        }
    }
}

/** A document whose canvases are TrackingCanvases: stub it as `document` to paint sprites onto them. */
export const trackingDocument = {
    createElement: () => new TrackingCanvas(),
};

/**
 * Pictures for a test's entities to wear, by sprite reference: `wear` a texture for a reference to hand
 * a material, and give the renderer the table to look it up in.
 */
export class TextureTable implements TextureLookup {
    readonly #textures = new Map<number, Texture>();

    /** A reference (never 0, which wears nothing) that this table turns into this texture. */
    wear(texture : Texture) : number {
        for (const [sprite, known] of this.#textures) if (known === texture) return sprite;
        const sprite = this.#textures.size + 1;
        this.#textures.set(sprite, texture);
        return sprite;
    }

    texture(sprite : number) : Texture | null {
        return this.#textures.get(sprite) ?? null;
    }
}

/** A lookup with no pictures at all, for drawing in a test that shows nobody's picture. */
export const NO_TEXTURES : TextureLookup = { texture: () => null };

/** A blank sprite of this size and lift on a TrackingCanvas named `name` (stub `document` with trackingDocument first). */
export function labelledSprite(name : string, width : number, height : number, liftY : number) : Texture {
    const texture = sprite(`labelled-${name}`, width, height, liftY, () => {});
    (texture.img as unknown as TrackingCanvas).label = name;
    return texture;
}

/** What `draw` paints on a tracking context already set to a world transform (2.5 times, the view's top left at (180, 110)), a line each. */
export function paintedBy(draw : (ctx : CanvasRenderingContext2D) => void) : string[] {
    const { context, take } = trackingContext();
    context.setTransform(2.5, 0, 0, 2.5, -450, -275);
    draw(context);
    return take();
}
