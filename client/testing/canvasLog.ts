/*
 * A canvas that writes down everything painted on it, a line a call, for a test to compare (the pictures art paints, a board's
 * frames in the draw golden, the debug view). It keeps what a real 2D context keeps about where and how a thing
 * lands (the transform as a matrix, worked in doubles as DOMMatrix does; alpha, blend, fill and stroke,
 * line, dash, font, text alignment, shadow, filter, smoothing and the clip), saved and restored on a
 * stack, and writes each call that paints (fill, stroke, fillRect, strokeRect, clearRect, drawImage,
 * fillText, strokeText, putImageData) with all of that as it was then. A path is written with the
 * call that fills or strokes it, each piece with the transform it was added under where that differs.
 *
 * Nothing is drawn: there are no pixels. A canvas is named by what has been painted on it (`label`,
 * a running hash of its lines since it was last sized or wiped clean), so a sprite or an offscreen
 * buffer drawn onto another is named by its picture, never by when it was made or where it lives.
 * getImageData reads solid pixels inside the box round everything painted so far and clear ones
 * outside it: enough for a sprite's measured base (where its shadow goes) to follow its drawing.
 */

/** A number as a line keeps it: whole numbers as they are, anything else to four decimal places, -0 as 0. */
export function logNumber(value : number) : string {
    if (Number.isInteger(value)) return value === 0 ? '0' : String(value);
    if (!Number.isFinite(value)) return String(value);
    const rounded = Math.round(value * 1e4) / 1e4;
    return rounded === 0 ? '0' : String(rounded);
}

const DECIMAL = /-?\d+\.\d+/g;

/** A colour, font or filter as written: any decimal in it to four places, so float noise in a worked-out `rgba(…)` can't move a line. */
export function logText(text : string) : string {
    return text.includes('.') ? text.replace(DECIMAL, (found) => logNumber(Number(found))) : text;
}

const numbers = (values : ArrayLike<number>) => Array.from(values, logNumber).join(',');

/** A 53-bit hash of a string (cyrb53), seeded, as 14 hex digits. Fast, and plenty for telling pictures apart. */
export function hashText(text : string, seed = 0) : string {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0').slice(2) + (h1 >>> 0).toString(16).padStart(8, '0');
}

function hashBytes(bytes : ArrayLike<number>) : string {
    let text = '';
    for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    return hashText(text);
}

/** What a canvas image is called in a line: a LoggingCanvas by its picture, anything else by its size. */
export function imageName(image : unknown) : string {
    if (image instanceof LoggingCanvas) return image.label;
    const { width, height } = image as { width : number; height : number };
    return `image ${width}x${height}`;
}

class LogGradient {
    readonly #made : string;
    readonly #stops : string[] = [];

    constructor(made : string) {
        this.#made = made;
    }

    addColorStop(offset : number, colour : string) {
        this.#stops.push(`${logNumber(offset)} ${logText(colour)}`);
    }

    toString() {
        return `${this.#made}{${this.#stops.join(';')}}`;
    }
}

class LogPattern {
    readonly #made : string;

    constructor(made : string) {
        this.#made = made;
    }

    setTransform() {}

    toString() {
        return this.#made;
    }
}

/** The points a piece of a path keeps within (its ends and control points, a circle's box), as x, y pairs in its own units. */
function extentOf(op : string, args : ArrayLike<number>) : number[] {
    switch (op[0]) {
        case 'A': {
            if (op === 'AT') return [args[0], args[1], args[2], args[3]];
            const [x, y, r] = [args[0], args[1], args[2]];
            return [x - r, y - r, x + r, y + r];
        }
        case 'E': {
            const [x, y, r] = [args[0], args[1], Math.max(args[2], args[3])];
            return [x - r, y - r, x + r, y + r];
        }
        case 'R': return [args[0], args[1], args[0] + args[2], args[1] + args[3]];
        // oxlint-disable-next-line unicorn/prefer-spread -- an ArrayLike, which spread can't take
        default: return Array.from(args);
    }
}

/** A Path2D that keeps what made it, for `fill(path)` and `stroke(path)` to write down. */
export class LogPath2D {
    readonly parts : string[] = [];
    /** Every point it keeps within, as x, y pairs in its own units. */
    readonly points : number[] = [];

    constructor(from? : LogPath2D) {
        if (from !== undefined) this.addPath(from);
    }

    #add(op : string, args : ArrayLike<number>) {
        this.parts.push(`${op}(${numbers(args)})`);
        this.points.push(...extentOf(op, args));
    }

    moveTo(...args : number[]) { this.#add('M', args); }
    lineTo(...args : number[]) { this.#add('L', args); }
    arc(x : number, y : number, r : number, a0 : number, a1 : number, ccw = false) { this.#add(ccw ? 'Accw' : 'A', [x, y, r, a0, a1]); }
    arcTo(...args : number[]) { this.#add('AT', args); }
    ellipse(x : number, y : number, rx : number, ry : number, rot : number, a0 : number, a1 : number, ccw = false) { this.#add(ccw ? 'Eccw' : 'E', [x, y, rx, ry, rot, a0, a1]); }
    rect(...args : number[]) { this.#add('R', args); }
    roundRect(x : number, y : number, w : number, h : number, radii : number | number[] = 0) { this.#add('RR', [x, y, w, h, ...(typeof radii === 'number' ? [radii] : radii)]); }
    quadraticCurveTo(...args : number[]) { this.#add('Q', args); }
    bezierCurveTo(...args : number[]) { this.#add('C', args); }
    closePath() { this.parts.push('Z'); }
    addPath(path : LogPath2D) {
        this.parts.push(...path.parts);
        this.points.push(...path.points);
    }
}

const IDENTITY = [1, 0, 0, 1, 0, 0] as const;

interface LogState {
    matrix : number[];
    alpha : number;
    blend : string;
    fillStyle : unknown;
    strokeStyle : unknown;
    lineWidth : number;
    lineCap : string;
    lineJoin : string;
    miterLimit : number;
    dash : number[];
    dashOffset : number;
    font : string;
    textAlign : string;
    textBaseline : string;
    direction : string;
    letterSpacing : string;
    shadowBlur : number;
    shadowColor : string;
    shadowOffsetX : number;
    shadowOffsetY : number;
    filter : string;
    smoothing : boolean;
    smoothingQuality : string;
    /** The clip as a chain of the paths clipped to, or '' for none. */
    clip : string;
}

const freshState = () : LogState => ({
    matrix: [...IDENTITY],
    alpha: 1,
    blend: 'source-over',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    dash: [],
    dashOffset: 0,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    direction: 'inherit',
    letterSpacing: '0px',
    shadowBlur: 0,
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    filter: 'none',
    smoothing: true,
    smoothingQuality: 'low',
    clip: '',
});

const copyState = (state : LogState) : LogState => ({ ...state, matrix: [...state.matrix], dash: [...state.dash] });

const FONT_SIZE = /(\d+(?:\.\d+)?)px/;

/** The 2D context of a LoggingCanvas: see the top of this file. */
export class LoggingContext {
    readonly canvas : LoggingCanvas;
    #state = freshState();
    #stack : LogState[] = [];
    #path : string[] = [];
    /** Where the path reaches, as x, y pairs on the canvas. */
    #pathPoints : number[] = [];
    /** The transform as a line writes it, worked out when first asked after it changes. */
    #matrixText : string | null = '1,0,0,1,0,0';

    constructor(canvas : LoggingCanvas) {
        this.canvas = canvas;
    }

    /** Back to how a fresh context starts, as setting a canvas's size does. */
    reset() {
        this.#state = freshState();
        this.#stack = [];
        this.#path = [];
        this.#pathPoints = [];
        this.#matrixText = '1,0,0,1,0,0';
    }

    // --- State ------------------------------------------------------------------------------------------------------------------------

    get globalAlpha() { return this.#state.alpha; }
    set globalAlpha(value : number) { if (Number.isFinite(value) && value >= 0 && value <= 1) this.#state.alpha = value; }
    get globalCompositeOperation() { return this.#state.blend; }
    set globalCompositeOperation(value : string) { this.#state.blend = value; }
    get fillStyle() { return this.#state.fillStyle; }
    set fillStyle(value : unknown) { this.#state.fillStyle = value; }
    get strokeStyle() { return this.#state.strokeStyle; }
    set strokeStyle(value : unknown) { this.#state.strokeStyle = value; }
    get lineWidth() { return this.#state.lineWidth; }
    set lineWidth(value : number) { if (Number.isFinite(value) && value > 0) this.#state.lineWidth = value; }
    get lineCap() { return this.#state.lineCap; }
    set lineCap(value : string) { this.#state.lineCap = value; }
    get lineJoin() { return this.#state.lineJoin; }
    set lineJoin(value : string) { this.#state.lineJoin = value; }
    get miterLimit() { return this.#state.miterLimit; }
    set miterLimit(value : number) { if (Number.isFinite(value) && value > 0) this.#state.miterLimit = value; }
    get lineDashOffset() { return this.#state.dashOffset; }
    set lineDashOffset(value : number) { if (Number.isFinite(value)) this.#state.dashOffset = value; }
    get font() { return this.#state.font; }
    set font(value : string) { this.#state.font = value; }
    get textAlign() { return this.#state.textAlign; }
    set textAlign(value : string) { this.#state.textAlign = value; }
    get textBaseline() { return this.#state.textBaseline; }
    set textBaseline(value : string) { this.#state.textBaseline = value; }
    get direction() { return this.#state.direction; }
    set direction(value : string) { this.#state.direction = value; }
    get letterSpacing() { return this.#state.letterSpacing; }
    set letterSpacing(value : string) { this.#state.letterSpacing = value; }
    get shadowBlur() { return this.#state.shadowBlur; }
    set shadowBlur(value : number) { if (Number.isFinite(value) && value >= 0) this.#state.shadowBlur = value; }
    get shadowColor() { return this.#state.shadowColor; }
    set shadowColor(value : string) { this.#state.shadowColor = value; }
    get shadowOffsetX() { return this.#state.shadowOffsetX; }
    set shadowOffsetX(value : number) { if (Number.isFinite(value)) this.#state.shadowOffsetX = value; }
    get shadowOffsetY() { return this.#state.shadowOffsetY; }
    set shadowOffsetY(value : number) { if (Number.isFinite(value)) this.#state.shadowOffsetY = value; }
    get filter() { return this.#state.filter; }
    set filter(value : string) { this.#state.filter = value; }
    get imageSmoothingEnabled() { return this.#state.smoothing; }
    set imageSmoothingEnabled(value : boolean) { this.#state.smoothing = value; }
    get imageSmoothingQuality() { return this.#state.smoothingQuality; }
    set imageSmoothingQuality(value : string) { this.#state.smoothingQuality = value; }

    setLineDash(segments : number[]) {
        if (segments.some((segment) => !Number.isFinite(segment) || segment < 0)) return;
        this.#state.dash = segments.length % 2 === 0 ? [...segments] : [...segments, ...segments];
    }

    getLineDash() {
        return [...this.#state.dash];
    }

    save() {
        this.#stack.push(copyState(this.#state));
    }

    restore() {
        const saved = this.#stack.pop();
        if (saved === undefined) return;
        this.#state = saved;
        this.#matrixText = null;
    }

    // --- The transform ----------------------------------------------------------------------------------------------------------------

    translate(x : number, y : number) {
        const m = this.#state.matrix;
        m[4] = m[0] * x + m[2] * y + m[4];
        m[5] = m[1] * x + m[3] * y + m[5];
        this.#matrixText = null;
    }

    scale(x : number, y : number) {
        const m = this.#state.matrix;
        m[0] *= x;
        m[1] *= x;
        m[2] *= y;
        m[3] *= y;
        this.#matrixText = null;
    }

    rotate(angle : number) {
        const m = this.#state.matrix;
        const [a, b, c, d] = m;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        m[0] = a * cos + c * sin;
        m[1] = b * cos + d * sin;
        m[2] = c * cos - a * sin;
        m[3] = d * cos - b * sin;
        this.#matrixText = null;
    }

    transform(a2 : number, b2 : number, c2 : number, d2 : number, e2 : number, f2 : number) {
        const [a, b, c, d, e, f] = this.#state.matrix;
        this.#state.matrix = [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
        this.#matrixText = null;
    }

    setTransform(a : number | { a : number; b : number; c : number; d : number; e : number; f : number } = 1, b = 0, c = 0, d = 1, e = 0, f = 0) {
        this.#state.matrix = typeof a === 'number' ? [a, b, c, d, e, f] : [a.a, a.b, a.c, a.d, a.e, a.f];
        this.#matrixText = null;
    }

    resetTransform() {
        this.setTransform(1, 0, 0, 1, 0, 0);
    }

    getTransform() {
        const [a, b, c, d, e, f] = this.#state.matrix;
        return { a, b, c, d, e, f, m11: a, m12: b, m21: c, m22: d, m41: e, m42: f, is2D: true, isIdentity: a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0 };
    }

    #matrix() {
        return this.#matrixText ??= numbers(this.#state.matrix);
    }

    // --- Paths ------------------------------------------------------------------------------------------------------------------------

    beginPath() {
        this.#path = [];
        this.#pathPoints = [];
    }

    /** These x, y pairs (in the current units) on the canvas, added to `into`. */
    #onCanvas(points : ArrayLike<number>, into : number[]) {
        const [a, b, c, d, e, f] = this.#state.matrix;
        for (let i = 0; i + 1 < points.length; i += 2) into.push(a * points[i] + c * points[i + 1] + e, b * points[i] + d * points[i + 1] + f);
        return into;
    }

    /** The path painted (this one, or a Path2D's under the transform now), as points on the canvas. */
    #reach(path? : unknown) {
        return path instanceof LogPath2D ? this.#onCanvas(path.points, []) : this.#pathPoints;
    }

    /** How far a stroke reaches past its path, on the canvas. */
    #strokeReach() {
        const [a, b] = this.#state.matrix;
        return this.#state.lineWidth / 2 * Math.hypot(a, b);
    }

    #add(op : string, args : ArrayLike<number>) {
        if (this.canvas.quiet) return;
        this.#path.push(`${op}(${numbers(args)})@${this.#matrix()}`);
        this.#onCanvas(extentOf(op, args), this.#pathPoints);
    }

    moveTo(x : number, y : number) { this.#add('M', [x, y]); }
    lineTo(x : number, y : number) { this.#add('L', [x, y]); }
    arc(x : number, y : number, r : number, a0 : number, a1 : number, ccw = false) { this.#add(ccw ? 'Accw' : 'A', [x, y, r, a0, a1]); }
    arcTo(...args : number[]) { this.#add('AT', args); }
    ellipse(x : number, y : number, rx : number, ry : number, rot : number, a0 : number, a1 : number, ccw = false) { this.#add(ccw ? 'Eccw' : 'E', [x, y, rx, ry, rot, a0, a1]); }
    rect(x : number, y : number, w : number, h : number) { this.#add('R', [x, y, w, h]); }
    roundRect(x : number, y : number, w : number, h : number, radii : number | number[] = 0) { this.#add('RR', [x, y, w, h, ...(typeof radii === 'number' ? [radii] : radii)]); }
    quadraticCurveTo(...args : number[]) { this.#add('Q', args); }
    bezierCurveTo(...args : number[]) { this.#add('C', args); }
    closePath() { if (!this.canvas.quiet) this.#path.push(`Z@${this.#matrix()}`); }

    /** The path as a line writes it: each piece added under the transform painted with as it is, the rest with theirs. */
    #pathText(path? : unknown) {
        if (path instanceof LogPath2D) return `p2d[${path.parts.join(' ')}]`;
        const now = `@${this.#matrix()}`;
        return `[${this.#path.map((part) => part.endsWith(now) ? part.slice(0, -now.length) : part).join(' ')}]`;
    }

    clip(path? : unknown, rule? : string) {
        const [shape, fillRule] = typeof path === 'string' ? [undefined, path] : [path, rule];
        const clipped = `${this.#pathText(shape)}${fillRule === undefined ? '' : fillRule}@${this.#matrix()}`;
        this.#state.clip = `${hashText(clipped, this.#state.clip.length)}${this.#state.clip === '' ? '' : `<${this.#state.clip}`}`;
    }

    isPointInPath() {
        return false;
    }

    isPointInStroke() {
        return false;
    }

    // --- What paints ------------------------------------------------------------------------------------------------------------------

    /** The state every painting call is written with. */
    #common() {
        const s = this.#state;
        let text = `m=${this.#matrix()}`;
        if (s.alpha !== 1) text += ` a=${logNumber(s.alpha)}`;
        if (s.blend !== 'source-over') text += ` b=${s.blend}`;
        if (s.clip !== '') text += ` clip=${s.clip}`;
        if (s.filter !== 'none') text += ` filter=${logText(s.filter)}`;
        if (s.shadowColor !== 'rgba(0, 0, 0, 0)' && (s.shadowBlur !== 0 || s.shadowOffsetX !== 0 || s.shadowOffsetY !== 0)) {
            text += ` shadow=${logNumber(s.shadowBlur)},${logText(s.shadowColor)},${logNumber(s.shadowOffsetX)},${logNumber(s.shadowOffsetY)}`;
        }
        return text;
    }

    #fillText() {
        return `fill=${logText(String(this.#state.fillStyle))}`;
    }

    #strokeText() {
        const s = this.#state;
        let text = `stroke=${logText(String(s.strokeStyle))} lw=${logNumber(s.lineWidth)} cap=${s.lineCap} join=${s.lineJoin}`;
        if (s.lineJoin === 'miter' && s.miterLimit !== 10) text += ` miter=${logNumber(s.miterLimit)}`;
        if (s.dash.length > 0) text += ` dash=${numbers(s.dash)}@${logNumber(s.dashOffset)}`;
        return text;
    }

    #textText() {
        const s = this.#state;
        let text = `font=${logText(s.font)} align=${s.textAlign} base=${s.textBaseline}`;
        if (s.direction !== 'inherit') text += ` dir=${s.direction}`;
        if (s.letterSpacing !== '0px') text += ` spacing=${s.letterSpacing}`;
        return text;
    }

    fill(path? : unknown, rule? : string) {
        if (this.canvas.quiet) return;
        const [shape, fillRule] = typeof path === 'string' ? [undefined, path] : [path, rule];
        this.canvas.cover(this.#reach(shape), 0);
        this.canvas.paint(`fill${fillRule === undefined ? '' : ` ${fillRule}`} ${this.#pathText(shape)} ${this.#fillText()} ${this.#common()}`);
    }

    stroke(path? : unknown) {
        if (this.canvas.quiet) return;
        this.canvas.cover(this.#reach(path), this.#strokeReach());
        this.canvas.paint(`stroke ${this.#pathText(path)} ${this.#strokeText()} ${this.#common()}`);
    }

    fillRect(x : number, y : number, w : number, h : number) {
        if (this.canvas.quiet) return;
        this.canvas.cover(this.#onCanvas([x, y, x + w, y, x, y + h, x + w, y + h], []), 0);
        this.canvas.paint(`fillRect ${numbers([x, y, w, h])} ${this.#fillText()} ${this.#common()}`);
    }

    strokeRect(x : number, y : number, w : number, h : number) {
        if (this.canvas.quiet) return;
        this.canvas.cover(this.#onCanvas([x, y, x + w, y, x, y + h, x + w, y + h], []), this.#strokeReach());
        this.canvas.paint(`strokeRect ${numbers([x, y, w, h])} ${this.#strokeText()} ${this.#common()}`);
    }

    clearRect(x : number, y : number, w : number, h : number) {
        if (this.canvas.quiet) return;
        const s = this.#state;
        const [a, b, c, d, e, f] = s.matrix;
        // Wiping the whole canvas leaves it as new: what was on it before no longer names it.
        if (s.clip === '' && b === 0 && c === 0) {
            const left = Math.min(a * x + e, a * (x + w) + e), right = Math.max(a * x + e, a * (x + w) + e);
            const top = Math.min(d * y + f, d * (y + h) + f), bottom = Math.max(d * y + f, d * (y + h) + f);
            if (left <= 0 && top <= 0 && right >= this.canvas.width && bottom >= this.canvas.height) {
                this.canvas.wipe();
                return;
            }
        }
        this.canvas.paint(`clearRect ${numbers([x, y, w, h])} m=${this.#matrix()}${s.clip === '' ? '' : ` clip=${s.clip}`}`);
    }

    drawImage(image : unknown, ...args : number[]) {
        if (this.canvas.quiet) return;
        const smoothing = this.#state.smoothing ? '' : ' crisp';
        const [dx, dy, dw, dh] = args.length >= 8 ? args.slice(4) : args.length >= 4 ? args : [args[0], args[1], (image as { width : number }).width, (image as { height : number }).height];
        this.canvas.cover(this.#onCanvas([dx, dy, dx + dw, dy, dx, dy + dh, dx + dw, dy + dh], []), 0);
        this.canvas.paint(`drawImage ${imageName(image)} ${numbers(args)}${smoothing} ${this.#common()}`);
    }

    fillText(text : string, x : number, y : number, maxWidth? : number) {
        if (this.canvas.quiet) return;
        this.canvas.paint(`fillText ${JSON.stringify(String(text))} ${numbers(maxWidth === undefined ? [x, y] : [x, y, maxWidth])} ${this.#textText()} ${this.#fillText()} ${this.#common()}`);
    }

    strokeText(text : string, x : number, y : number, maxWidth? : number) {
        if (this.canvas.quiet) return;
        this.canvas.paint(`strokeText ${JSON.stringify(String(text))} ${numbers(maxWidth === undefined ? [x, y] : [x, y, maxWidth])} ${this.#textText()} ${this.#strokeText()} ${this.#common()}`);
    }

    putImageData(data : { data : ArrayLike<number>; width : number; height : number }, ...args : number[]) {
        if (this.canvas.quiet) return;
        this.canvas.paint(`putImageData ${data.width}x${data.height}#${hashBytes(data.data)} ${numbers(args)}`);
    }

    // --- Reading ----------------------------------------------------------------------------------------------------------------------

    /** As wide as the font is tall, a little over half of it for every character: a stand-in, the same every run. */
    measureText(text : string) {
        const size = Number(FONT_SIZE.exec(this.#state.font)?.[1] ?? 10);
        const width = String(text).length * size * 0.55;
        return {
            width,
            actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
            actualBoundingBoxAscent: size * 0.75, actualBoundingBoxDescent: size * 0.25,
            fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2,
        };
    }

    /** Solid wherever anything has been painted (inside the box round everything painted since it was cleared), clear elsewhere. */
    getImageData(x : number, y : number, width : number, height : number) {
        const data = new Uint8ClampedArray(width * height * 4);
        const [left, top, right, bottom] = this.canvas.painted;
        for (let row = Math.max(0, Math.floor(top) - y); row < Math.min(height, Math.ceil(bottom) - y); row++) {
            for (let column = Math.max(0, Math.floor(left) - x); column < Math.min(width, Math.ceil(right) - x); column++) data[(row * width + column) * 4 + 3] = 255;
        }
        return { data, width, height };
    }

    createImageData(width : number | { width : number; height : number }, height? : number) {
        const [w, h] = typeof width === 'number' ? [width, height ?? 0] : [width.width, width.height];
        return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    }

    createLinearGradient(...args : number[]) {
        return new LogGradient(`linear(${numbers(args)})`);
    }

    createRadialGradient(...args : number[]) {
        return new LogGradient(`radial(${numbers(args)})`);
    }

    createConicGradient(...args : number[]) {
        return new LogGradient(`conic(${numbers(args)})`);
    }

    createPattern(image : unknown, repetition : string | null) {
        return new LogPattern(`pattern(${imageName(image)},${repetition ?? 'repeat'})`);
    }
}

/**
 * A canvas whose context is a LoggingContext. Its `label` names its picture: a hash of every line
 * painted on it since it was last sized or wiped. `sink`, if set, is handed each line as it's painted.
 */
export class LoggingCanvas {
    #width = 300;
    #height = 150;
    #picture = '';
    readonly #context = new LoggingContext(this);
    /** Hears each line painted on this canvas, if set. */
    sink : ((line : string) => void) | null = null;
    /**
     * While set, nothing painted on it is written down or changes its label (a board drawn between the
     * frames a test looks at, where working out the lines is all the cost): only the context's state is kept.
     */
    quiet = false;
    style : Record<string, string> = {};
    className = '';
    clientWidth = 0;
    clientHeight = 0;

    constructor() {
        this.wipe();
    }

    get label() {
        return `#${this.#picture}`;
    }

    get width() {
        return this.#width;
    }

    set width(width : number) {
        this.#width = Math.max(0, Math.floor(width));
        this.#resized();
    }

    get height() {
        return this.#height;
    }

    set height(height : number) {
        this.#height = Math.max(0, Math.floor(height));
        this.#resized();
    }

    #resized() {
        this.#context.reset();
        this.wipe();
    }

    /** The box round everything painted on it since it was last cleared, on the canvas: left, top, right, bottom. */
    readonly painted = [Infinity, Infinity, -Infinity, -Infinity];

    /** Clear all over, as when made: nothing painted on it names it any more. */
    wipe() {
        this.#picture = hashText(`${this.#width}x${this.#height}`);
        this.painted.splice(0, 4, Infinity, Infinity, -Infinity, -Infinity);
    }

    /** Something was painted reaching these points (x, y pairs on the canvas), and `margin` past them. */
    cover(points : readonly number[], margin : number) {
        const box = this.painted;
        for (let i = 0; i + 1 < points.length; i += 2) {
            box[0] = Math.min(box[0], points[i] - margin);
            box[1] = Math.min(box[1], points[i + 1] - margin);
            box[2] = Math.max(box[2], points[i] + margin);
            box[3] = Math.max(box[3], points[i + 1] + margin);
        }
    }

    /** A line painted on it: added to its picture, and handed on. */
    paint(line : string) {
        this.#picture = hashText(this.#picture + line);
        this.sink?.(line);
    }

    getContext() {
        return this.#context as unknown as CanvasRenderingContext2D;
    }

    toDataURL() {
        return `data:image/png;logged,${this.#picture}`;
    }

    getBoundingClientRect() {
        return { left: 0, top: 0, right: this.#width, bottom: this.#height, width: this.#width, height: this.#height, x: 0, y: 0 };
    }

    /** What listens on it, by event type: the last listener added for each. */
    readonly listeners = new Map<string, (event : unknown) => void>();

    addEventListener(type : string, listener : (event : unknown) => void) {
        this.listeners.set(type, listener);
    }

    removeEventListener(type : string) {
        this.listeners.delete(type);
    }

    setPointerCapture() {}
}

/** A document whose canvases are LoggingCanvases: stub it as `document` (and `Path2D` as LogPath2D) to paint onto them. */
export const loggingDocument = {
    createElement: () => new LoggingCanvas(),
};
