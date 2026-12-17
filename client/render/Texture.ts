import type { ListedPicture } from './ListedPicture';

export type TextureSource = HTMLImageElement | HTMLCanvasElement;

/**
 * A picture's companion plane: numbers laid over it pixel for pixel (a normal map's directions), not a colour. Copied to the GPU
 * as it is, straight (not premultiplied by its alpha) and with no colour conversion, and sampled to the pixel: an `ImageBitmap`
 * made with `premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'` keeps every pixel as it was.
 */
export type PlaneSource = TextureSource | ImageBitmap;

/** Makes a described texture's pixels, where pictures are painted (see `Texture.described`). */
export type PixelMaker = () => TextureSource;

/** Described textures painted since `letPaintedGo` last ran, or null while no one keeps count (see `keepCountOfPainted`). */
let painted : Texture[] | null = null;

/**
 * From now on, every described texture painted is noted, so `letPaintedGo` can let its pixels go: the paint worker's, which
 * keeps no picture once it has sent it.
 */
export function keepCountOfPainted() {
    painted ??= [];
}

/**
 * Lets go of the pixels of every described texture painted since this last ran (while counted, `keepCountOfPainted`),
 * each canvas handed to `release` (the canvas pool). Each is painted again if it's next asked for. Hands back the bytes
 * let go (four a pixel).
 */
export function letPaintedGo(release : (canvas : HTMLCanvasElement) => void) : number {
    if (painted === null || painted.length === 0) return 0;
    let bytes = 0;
    const textures = painted;
    painted = [];
    for (let i = 0; i < textures.length; i++) {
        const texture = textures[i];
        if (!texture.hasPixels) continue;
        const img = texture.img;
        bytes += img.width * img.height * 4;
        texture.dropPixels();
        if ('getContext' in img) release(img);
    }
    return bytes;
}

/**
 * A picture to stand in the world: its image, how big it's drawn (world units, whatever the
 * image's own pixel size) and how far up from the spot it's placed at its box is drawn (`liftY`),
 * so a sprite stands on that spot wherever in its box its feet are painted.
 *
 * A picture made by `sprite()` is described: it knows its key, size and lift, and how to paint its pixels, but has
 * none until something asks for them (`img`). On the page nothing should: its pixels come to the GPU from the paint
 * worker, by its key (`client/paint/PictureSupply.ts`). Where pictures are painted (the worker, the tests) they are
 * painted as they're made. A texture made round a canvas of its own (words, glyphs, a level's own shapes) has its
 * pixels from the start.
 */
export class Texture {
    width : number;
    height : number;
    /** How far above the spot it's placed at the middle of its box is drawn, in world units. */
    liftY : number;
    /**
     * The picture as the several pictures and shapes it's made of, for a renderer that draws by the draw list to stand
     * in place of `img` (the cake monster's rig): null for a picture that is only its image.
     */
    listed : ListedPicture | null = null;
    /** The key it was recorded under (`recordPicture`), or null for one never recorded. */
    key : string | null = null;
    /**
     * Another picture whose base its shadow stands on, in place of its own (the cake monster's rig, whose own picture is
     * never painted on the page: it stands where the monster at rest does). Null for its own.
     */
    standsLike : Texture | null = null;
    /**
     * Numbers its art worked out as it painted it, for whoever lays out round it: a picture of words' box round the point
     * it's drawn at, a glyph's advance. They come back with the picture from the paint worker (`SheetPicture.measures`).
     */
    measures : readonly number[] = [];
    /**
     * Whether its size (and `measures`) are known. A picture whose size its painting works out (words, glyphs) has none
     * on the page until its picture comes from the paint worker; whatever lays out round it draws nothing till then.
     */
    isSized = true;
    /**
     * Its companion plane (normals, `PlaneSource`), the same size as its picture, copied in beside it wherever it goes on the GPU and
     * read by a look that asks for it (`SpriteLook`); null for none, which such a look reads as flat.
     */
    plane : PlaneSource | null = null;
    #img : TextureSource | null;
    #make : PixelMaker | null = null;
    #version = 0;

    constructor(img : TextureSource | null, width : number, height : number, liftY = 0) {
        this.#img = img;
        this.width = width;
        this.height = height;
        this.liftY = liftY;
    }

    /** A texture with no pixels yet: `make` paints them the first time they're asked for (`img`). */
    static described(width : number, height : number, liftY : number, make : PixelMaker) : Texture {
        const texture = new Texture(null, width, height, liftY);
        texture.describeBy(make);
        return texture;
    }

    /** Makes a texture made with no picture described: `make` paints its pixels the first time they're asked for. */
    describeBy(make : PixelMaker) {
        this.#make = make;
    }

    /** Whether it is described (made by `sprite()`): its pixels come by its key, not from its own canvas. */
    get isDescribed() : boolean {
        return this.#make !== null;
    }

    /** Whether its pixels are here now. */
    get hasPixels() : boolean {
        return this.#img !== null;
    }

    /** Its picture, painted now if it's described and hasn't been yet. Replacing it moves its `version` on. */
    get img() : TextureSource {
        if (this.#img === null) {
            if (this.#make === null) throw new Error('A texture with no picture and nothing to paint one');
            this.#img = this.#make();
            painted?.push(this);
        }
        return this.#img;
    }

    set img(img : TextureSource) {
        this.#img = img;
        this.#version++;
    }

    /** Lets its pixels go, to be painted afresh when they're next asked for (a described texture at a new resolution). */
    dropPixels() {
        if (this.#make === null) throw new Error('Only a described texture can let its pixels go');
        this.#img = null;
        this.#version++;
    }

    /**
     * How many times its picture has changed since it was made: replaced (`img`) or painted over in
     * place (`repainted()`). Whatever keeps a copy of the picture (the GPU's atlas) keys it on the
     * texture and this, and copies it again when it moves.
     */
    get version() : number {
        return this.#version;
    }

    /** Says its picture was painted over in place, on the same canvas, so a copy of it is out of date. */
    repainted() {
        this.#version++;
    }

    /** The image's own size in pixels: all of it is drawn, at the texture's size. */
    get sourceWidth() : number {
        return this.img.width;
    }

    get sourceHeight() : number {
        return this.img.height;
    }

    /** Its foot line: how far below the spot it's placed at the bottom of its box is (half its height, less its lift). */
    get footY() : number {
        return this.height / 2 - this.liftY;
    }
}

/**
 * Turns a sprite reference (a plain number the simulation holds in place of a picture) into the picture
 * to draw, or null for none. The game's own is its sprite book; a test may hand the renderer a table.
 */
export interface TextureLookup {
    texture(sprite : number) : Texture | null;
}
