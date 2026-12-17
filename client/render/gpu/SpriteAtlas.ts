import { TextureUse } from './gpuFlags';
import type { PlaneSource, Texture, TextureSource } from '../Texture';
import type { HeldSource } from '../draw/HeldPicture';
import type { PictureSpot } from './Batcher';
import { PackedSpot, ShelfPacker } from './ShelfPacker';
import { readable } from './readable';

/*
 * The sprites' pictures on the GPU: pages of one `texture_2d_array`, bound once for every sprite in
 * it, each picture premultiplied, with a gutter of one pixel all round that repeats its edge, so sampling
 * between its edge and the gutter gives its edge (as a canvas draws an image, clamped) and never a
 * neighbour. A picture comes in one of two ways:
 * - From a sheet the paint worker painted (`takeFromSheet`), kept by its key: copied once, gutter and all, as the
 *   sheet arrives, and found by its key (`findKey`). One that's lost (its page emptied, the atlas reset) is told to
 *   `onLost`, to be asked for again.
 * - From a texture's own canvas (words, glyphs, a level's own shapes): copied the first time it's drawn (and again
 *   whenever its texture's `version` moves on), its gutter made with eight more copies.
 * Where each goes is the shelf packer's, plain data. The array grows a page at a time as pages are wanted.
 * Pictures are never taken out one by one; when every sprite is painted afresh (a new resolution), `reset()`
 * starts again with no pages.
 *
 * It is bounded at `mostPages`, in one of two ways (`WhenFull`):
 * - The sprites' (`EMPTY_IDLE_PAGE`): a new picture goes on a page drawn from this frame or the last, or on a
 *   new page while there are fewer than that many, not into room left on a page gone quiet, so what's drawn at
 *   one time is kept together and an old page goes idle whole (the furniture of a zone she has left). Past
 *   that, a picture that finds no such room empties the page drawn from longest ago, if nothing on it has been
 *   drawn for `IDLE_FRAMES`, and goes there. Whatever was on it (another zone's furniture, a slot left behind by
 *   a picture repainted at another size) is copied in again if it's drawn again, as on its first showing.
 *   Emptying a page copies nothing: the frame pays only for the new picture's copy, which it needed anyway.
 *   With no page idle, it goes wherever there is room, and failing that on a page more: what is on screen
 *   together always has room.
 * - The transient pictures' (`START_AGAIN`: words, see `TransientTexture`), whose pictures come and go:
 *   when a picture finds no room in that many pages it is put on a page more, for this frame, and the atlas
 *   starts again empty as the next frame begins (`beginFrame`): whatever is still drawn is copied in again
 *   as it's next drawn.
 */

/** Pages are this many pixels square: a 2x sprite of the house's biggest furniture fits several to a shelf, and a page is 16 MB. */
export const ATLAS_PAGE = 2048;
/** A picture wider or taller than this (half a page) gets a texture of its own (`OwnTextures`). */
export const ATLAS_MOST = ATLAS_PAGE / 2;
/**
 * The sprites' pages before an idle one is emptied for new pictures (48 MB): a long tour of a whole house at sprites'
 * resolution 2 (the least Auto paints them at) put 464 pictures, about 23 MB of slots, on three pages; the fight's
 * took two, the toy train's level one.
 */
export const SPRITE_PAGES = 3;
/** How many frames a page must go undrawn from before it may be emptied (ten seconds at 60 a second): nothing on it is near her. */
export const IDLE_FRAMES = 600;
/** The gutter round each picture, in pixels. */
const GUTTER = 1;
const BYTES_PER_PIXEL = 4;

/** What a bounded atlas does when a picture finds no room in its pages (see the top of this file). */
export enum WhenFull {
    EMPTY_IDLE_PAGE,
    START_AGAIN,
}

/** Where a texture's picture is in the atlas, for which version of it, and for which emptying of its page. */
class AtlasEntry {
    /** The key of a picture taken from a sheet, or null for a texture's own canvas. */
    key : string | null = null;
    version = -1;
    page = 0;
    emptied = 0;
    x = 0;
    y = 0;
    width = 0;
    height = 0;
    /** Whether its companion plane was copied into the planes beside it. */
    hasPlane = false;
}

/** A picture's slot, its box with the gutter, in bytes. */
function slotBytes(width : number, height : number) : number {
    return (width + GUTTER * 2) * (height + GUTTER * 2) * BYTES_PER_PIXEL;
}

export class SpriteAtlas {
    readonly #device : GPUDevice;
    readonly #pageSize : number;
    /** The most pages it keeps (see `WhenFull`). */
    readonly mostPages : number;
    readonly #whenFull : WhenFull;
    readonly #packer : ShelfPacker;
    /** Set when a picture went past `mostPages` (`START_AGAIN`): it starts again as the next frame begins. */
    #startsAgain = false;
    /** How many times it has started again because it was full. */
    fullRestarts = 0;
    /** How many times a page has been emptied for new pictures (`EMPTY_IDLE_PAGE`). */
    pagesEmptied = 0;
    #entries = new WeakMap<Texture, AtlasEntry>();
    /** Pictures taken from sheets, by key. */
    readonly #byKey = new Map<string, AtlasEntry>();
    /** Told the keys of pictures taken from sheets that are gone (their page emptied, or everything reset). */
    onLost : ((keys : readonly string[]) => void) | null = null;
    #texture : GPUTexture | null = null;
    #view : GPUTextureView | null = null;
    /**
     * The companion planes (`Texture.plane`), page for page as the pictures are, made the first time a picture with one is copied
     * in (most games never have one, and pay nothing for them), and grown with the pictures' pages.
     */
    #planes : GPUTexture | null = null;
    #planesView : GPUTextureView | null = null;
    #layers = 0;
    readonly #placed = new PackedSpot();
    /** Moves on whenever the texture array is made anew (grown, or reset), so a bind group made of it is out of date. */
    generation = 0;
    /** Bytes copied in since last asked (`takeUploaded`). */
    #uploaded = 0;
    /** Frames begun; and by page, the last frame drawn from, how many times it's been emptied, and the pictures and slot bytes on it. */
    #frame = 0;
    readonly #lastDrawn : number[] = [];
    readonly #emptied : number[] = [];
    readonly #pagePictures : number[] = [];
    readonly #pageBytes : number[] = [];
    /** By page, whether it's been drawn from this frame or the last: worked out afresh as each picture is placed. */
    readonly #onScreen : boolean[] = [];
    /** Pictures placed and still where they were placed. */
    pictures = 0;
    /** Slots left behind by a picture repainted at another size and placed again, all told, and their bytes. */
    leftBehind = 0;
    leftBehindBytes = 0;

    constructor(device : GPUDevice, pageSize = ATLAS_PAGE, mostPages = SPRITE_PAGES, whenFull = WhenFull.EMPTY_IDLE_PAGE) {
        this.#device = device;
        this.#pageSize = pageSize;
        this.mostPages = mostPages;
        this.#whenFull = whenFull;
        this.#packer = new ShelfPacker(pageSize);
    }

    /** A frame begins: one that starts again (`START_AGAIN`) and went past its pages last frame starts again empty. */
    beginFrame() {
        this.#frame++;
        if (!this.#startsAgain) return;
        this.#startsAgain = false;
        this.fullRestarts++;
        this.reset();
    }

    /** Whether a picture this big belongs here, rather than in a texture of its own. */
    static fits(width : number, height : number) : boolean {
        return width <= ATLAS_MOST && height <= ATLAS_MOST;
    }

    /** Pages in use. */
    get pages() : number {
        return this.#packer.pages;
    }

    /** The texture array's size on the GPU, in bytes. */
    get bytes() : number {
        return this.#layers * this.#pageSize * this.#pageSize * BYTES_PER_PIXEL * (this.#planes === null ? 1 : 2);
    }

    /** The bytes in the slots of the pictures still where they were placed, gutters and all. */
    get usedBytes() : number {
        let bytes = 0;
        for (let page = 0; page < this.#pageBytes.length; page++) bytes += this.#pageBytes[page];
        return bytes;
    }

    /** The bytes copied in since this was last asked. */
    takeUploaded() : number {
        const uploaded = this.#uploaded;
        this.#uploaded = 0;
        return uploaded;
    }

    /** The whole array, to bind (made first if nothing's in it yet). */
    get view() : GPUTextureView {
        if (this.#view === null) this.#grow(1);
        return this.#view!;
    }

    /** The companion planes, to bind beside the pictures: null while no picture has had one. */
    get planesView() : GPUTextureView | null {
        return this.#planesView;
    }

    /** Where a texture's picture is, copied in first if it isn't there, has changed since, or its page was emptied. */
    find(texture : Texture, spot : PictureSpot) {
        const img = texture.img;
        let entry = this.#entries.get(texture);
        if (entry === undefined || entry.version !== texture.version || entry.emptied !== this.#emptied[entry.page]) {
            const width = img.width, height = img.height;
            const wasEmptied = entry !== undefined && entry.emptied !== this.#emptied[entry.page];
            // A picture repainted the same size goes back where it was; any other gets a new place (the old one is left until its page is emptied).
            if (entry === undefined || wasEmptied || entry.width !== width || entry.height !== height) {
                if (entry !== undefined && !wasEmptied) this.#leaveBehind(entry);
                entry = entry ?? new AtlasEntry();
                this.#place(entry, width, height);
                this.#entries.set(texture, entry);
            }
            entry.version = texture.version;
            this.#copy(img, entry, this.#texture!, true);
            entry.hasPlane = texture.plane !== null;
            if (texture.plane !== null) this.#copy(texture.plane, entry, this.#planesMade(), false);
        }
        this.#spotOf(entry, spot);
    }

    /** The planes, made now (as many pages as the pictures have) if they weren't. */
    #planesMade() : GPUTexture {
        if (this.#planes === null) {
            this.#planes = this.#array(this.#layers);
            this.#planesView = this.#planes.createView({ dimension: '2d-array' });
            this.generation++;
        }
        return this.#planes;
    }

    /**
     * Copies a picture from a sheet in, kept by its key: `x`, `y` its top left on the sheet and `width` by `height` its
     * size in pixels, with the sheet's gutter round it, copied with it in one go. A key still held is copied again in place
     * if it's the same size, and placed afresh if not.
     */
    takeFromSheet(key : string, sheet : HeldSource, x : number, y : number, width : number, height : number, plane : HeldSource | null = null) {
        let entry = this.#byKey.get(key);
        if (entry !== undefined && entry.emptied !== this.#emptied[entry.page]) entry = undefined;
        if (entry !== undefined && (entry.width !== width || entry.height !== height)) {
            this.#leaveBehind(entry);
            entry = undefined;
        }
        if (entry === undefined) {
            entry = new AtlasEntry();
            entry.key = key;
            entry.hasPlane = false;
            this.#place(entry, width, height);
            this.#byKey.set(key, entry);
        }
        // Just placed: its page counts as drawn from, so the next picture of the sheet doesn't empty it again.
        this.#lastDrawn[entry.page] = this.#frame;
        entry.hasPlane = plane !== null;
        if (width === 0 || height === 0) return;
        this.#device.queue.copyExternalImageToTexture({ source: readable(sheet), origin: { x: x - GUTTER, y: y - GUTTER } },
            { texture: this.#texture!, origin: { x: entry.x, y: entry.y, z: entry.page }, premultipliedAlpha: true },
            { width: width + GUTTER * 2, height: height + GUTTER * 2 });
        this.#uploaded += slotBytes(width, height);
        if (plane === null) return;
        // The plane sheet's picture at the same place on it, gutter and all, as it is.
        this.#device.queue.copyExternalImageToTexture({ source: readable(plane), origin: { x: x - GUTTER, y: y - GUTTER } },
            { texture: this.#planesMade(), origin: { x: entry.x, y: entry.y, z: entry.page }, premultipliedAlpha: false },
            { width: width + GUTTER * 2, height: height + GUTTER * 2 });
        this.#uploaded += slotBytes(width, height);
    }

    /** Where the picture taken from a sheet under `key` is; false if it isn't here (never taken, or lost since). */
    findKey(key : string, spot : PictureSpot) : boolean {
        const entry = this.#byKey.get(key);
        if (entry === undefined) return false;
        if (entry.emptied !== this.#emptied[entry.page]) {
            this.#byKey.delete(key);
            return false;
        }
        this.#spotOf(entry, spot);
        return true;
    }

    /** The keys of every picture taken from a sheet and still held. */
    get keys() : string[] {
        return [...this.#byKey.keys()];
    }

    #spotOf(entry : AtlasEntry, spot : PictureSpot) {
        this.#lastDrawn[entry.page] = this.#frame;
        spot.binding = this;
        spot.hasPlane = entry.hasPlane;
        spot.layer = entry.page;
        const size = this.#pageSize;
        spot.u0 = (entry.x + GUTTER) / size;
        spot.v0 = (entry.y + GUTTER) / size;
        spot.u1 = (entry.x + GUTTER + entry.width) / size;
        spot.v1 = (entry.y + GUTTER + entry.height) / size;
    }

    /** A picture about to be placed again elsewhere: its old slot stays taken, unused, until its page is emptied. */
    #leaveBehind(entry : AtlasEntry) {
        const bytes = slotBytes(entry.width, entry.height);
        this.leftBehind++;
        this.leftBehindBytes += bytes;
        this.#pagePictures[entry.page]--;
        this.#pageBytes[entry.page] -= bytes;
        this.pictures--;
    }

    #place(entry : AtlasEntry, width : number, height : number) {
        const placed = this.#placed, packer = this.#packer;
        const across = width + GUTTER * 2, down = height + GUTTER * 2;
        const room = this.#whenFull === WhenFull.START_AGAIN ? packer.place(across, down, placed, true) : this.#placeByWhenDrawn(across, down);
        if (!room) throw new Error(`A picture ${width}x${height} is too big for the atlas`);
        const page = placed.page;
        while (this.#emptied.length <= page) {
            this.#emptied.push(0);
            this.#lastDrawn.push(this.#frame);
            this.#pagePictures.push(0);
            this.#pageBytes.push(0);
        }
        entry.page = page;
        entry.emptied = this.#emptied[page];
        entry.x = placed.x;
        entry.y = placed.y;
        entry.width = width;
        entry.height = height;
        this.#pagePictures[page]++;
        this.#pageBytes[page] += slotBytes(width, height);
        this.pictures++;
        if (this.#whenFull === WhenFull.START_AGAIN && packer.pages > this.mostPages) this.#startsAgain = true;
        if (packer.pages > this.#layers) this.#grow(packer.pages);
    }

    /**
     * Places a slot `across` by `down` (`EMPTY_IDLE_PAGE`), keeping what's drawn at one time together so an old page goes
     * idle whole: on a page drawn from this frame or the last (or a new page, while there are fewer than `mostPages`);
     * else on an idle page, emptied for it; else wherever there's room; else on a page more, past the bound.
     */
    #placeByWhenDrawn(across : number, down : number) : boolean {
        const placed = this.#placed, packer = this.#packer, onScreen = this.#onScreen;
        onScreen.length = this.#lastDrawn.length;
        for (let page = 0; page < onScreen.length; page++) onScreen[page] = this.#frame - this.#lastDrawn[page] <= 1;
        if (packer.place(across, down, placed, packer.pages < this.mostPages, onScreen)) return true;
        const idle = this.#idlest();
        if (idle >= 0) {
            this.#empty(idle);
            onScreen[idle] = true;
            if (packer.place(across, down, placed, false, onScreen)) return true;
        }
        return packer.place(across, down, placed, true);
    }

    /** The page drawn from longest ago, if nothing on it has been drawn for `IDLE_FRAMES`; -1 if every page has. */
    #idlest() : number {
        let idlest = -1;
        for (let page = 0; page < this.#lastDrawn.length; page++) {
            const last = this.#lastDrawn[page];
            if (this.#frame - last < IDLE_FRAMES) continue;
            if (idlest < 0 || last < this.#lastDrawn[idlest]) idlest = page;
        }
        return idlest;
    }

    /** A page emptied: what was on it is placed and copied in again if it's drawn again, and new pictures are copied over its pixels. */
    #empty(page : number) {
        this.#packer.emptyPage(page);
        this.#emptied[page]++;
        this.pictures -= this.#pagePictures[page];
        this.#pagePictures[page] = 0;
        this.#pageBytes[page] = 0;
        this.pagesEmptied++;
        const lost : string[] = [];
        for (const [key, entry] of this.#byKey) {
            if (entry.page !== page) continue;
            this.#byKey.delete(key);
            lost.push(key);
        }
        if (lost.length > 0) this.onLost?.(lost);
    }

    /**
     * The picture into its place, and its edges into the gutter round it: into the pictures premultiplied by its alpha, as a canvas
     * keeps them; into the planes (`isColour` false) as they are, straight and with no colour conversion.
     */
    #copy(img : PlaneSource, entry : AtlasEntry, texture : GPUTexture, isColour : boolean) {
        const { width, height, x, y, page } = entry;
        if (width === 0 || height === 0) return;
        readable(img as TextureSource);
        const into =(fromX : number, fromY : number, across : number, down : number, toX : number, toY : number) => {
            this.#device.queue.copyExternalImageToTexture({ source: img, origin: { x: fromX, y: fromY } },
                { texture, origin: { x: toX, y: toY, z: page }, premultipliedAlpha: isColour }, { width: across, height: down });
        };
        const left = x + GUTTER, top = y + GUTTER, right = left + width, bottom = top + height;
        into(0, 0, width, height, left, top);
        into(0, 0, width, 1, left, top - 1);
        into(0, height - 1, width, 1, left, bottom);
        into(0, 0, 1, height, left - 1, top);
        into(width - 1, 0, 1, height, right, top);
        into(0, 0, 1, 1, left - 1, top - 1);
        into(width - 1, 0, 1, 1, right, top - 1);
        into(0, height - 1, 1, 1, left - 1, bottom);
        into(width - 1, height - 1, 1, 1, right, bottom);
        this.#uploaded += slotBytes(width, height);
    }

    /** A texture array of `layers` pages, as the pictures' and the planes' are. */
    #array(layers : number) : GPUTexture {
        return this.#device.createTexture({
            size: { width: this.#pageSize, height: this.#pageSize, depthOrArrayLayers: Math.max(1, layers) },
            format: 'rgba8unorm',
            usage: TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST | TextureUse.COPY_SRC | TextureUse.RENDER_ATTACHMENT,
        });
    }

    /** A texture array of `layers` pages, with every page of the old one copied into it. */
    #grow(layers : number) {
        const device = this.#device;
        const texture = device.createTexture({
            size: { width: this.#pageSize, height: this.#pageSize, depthOrArrayLayers: layers },
            format: 'rgba8unorm',
            usage: TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST | TextureUse.COPY_SRC | TextureUse.RENDER_ATTACHMENT,
        });
        const old = this.#texture;
        if (old !== null) {
            const encoder = device.createCommandEncoder();
            encoder.copyTextureToTexture({ texture: old }, { texture }, { width: this.#pageSize, height: this.#pageSize, depthOrArrayLayers: this.#layers });
            device.queue.submit([encoder.finish()]);
            old.destroy();
        }
        const oldPlanes = this.#planes;
        if (oldPlanes !== null) {
            const planes = this.#array(layers);
            const encoder = device.createCommandEncoder();
            encoder.copyTextureToTexture({ texture: oldPlanes }, { texture: planes }, { width: this.#pageSize, height: this.#pageSize, depthOrArrayLayers: this.#layers });
            device.queue.submit([encoder.finish()]);
            oldPlanes.destroy();
            this.#planes = planes;
            this.#planesView = planes.createView({ dimension: '2d-array' });
        }
        this.#texture = texture;
        this.#view = texture.createView({ dimension: '2d-array' });
        this.#layers = layers;
        this.generation++;
    }

    /** Every picture forgotten and every page let go: they're copied in afresh as they're next drawn. */
    reset() {
        this.#texture?.destroy();
        this.#texture = null;
        this.#view = null;
        this.#planes?.destroy();
        this.#planes = null;
        this.#planesView = null;
        this.#layers = 0;
        this.#packer.reset();
        this.#entries = new WeakMap();
        this.#startsAgain = false;
        this.generation++;
        this.#emptied.length = 0;
        this.#lastDrawn.length = 0;
        this.#pagePictures.length = 0;
        this.#pageBytes.length = 0;
        this.pictures = 0;
        if (this.#byKey.size === 0) return;
        const lost = [...this.#byKey.keys()];
        this.#byKey.clear();
        this.onLost?.(lost);
    }
}
