import { TextureUse } from './gpuFlags';
import type { PlaneSource, Texture } from '../Texture';
import type { HeldPicture, HeldSource } from '../draw/HeldPicture';
import type { PictureSpot } from './Batcher';
import { readable } from './readable';

/*
 * Pictures too big for a share of an atlas page, each a texture of its own: a big picture from a paint
 * worker's sheet, kept by its key (`takeFromSheet`, let go of by `forgetKeys`); a texture's own canvas
 * copied in at first use, premultiplied, and again whenever its `version` moves on; a held picture's
 * (each floor picture, 1344 or 2016 pixels square) copied in once as it's handed over (`hold`), its canvas
 * given back only once the copy is done (`CopiesInFlight`). Kept until `release`d (or `reset`). Each is its own binding,
 * so a sprite of one breaks a batch.
 */

const BYTES_PER_PIXEL = 4;

/** A picture's own texture, and what the shader binds for it. */
export class OwnTexture {
    version = -1;
    bindGroup : GPUBindGroup | null = null;
    /** Its companion plane's texture (`Texture.plane`), the same size, or null for none. */
    plane : GPUTexture | null = null;
    planeView : GPUTextureView | null = null;

    constructor(readonly texture : GPUTexture, readonly view : GPUTextureView, readonly width : number, readonly height : number) {}

    get bytes() : number {
        return this.width * this.height * BYTES_PER_PIXEL * (this.plane === null ? 1 : 2);
    }
}

export class OwnTextures {
    readonly #device : GPUDevice;
    /** By the texture or held picture it's for. */
    #entries = new WeakMap<object, OwnTexture>();
    /** Big pictures taken from sheets, by key. */
    readonly #byKey = new Map<string, OwnTexture>();
    /** Every one made and not yet released, to count and to let go of. */
    readonly #live = new Set<OwnTexture>();
    /** Those of held pictures, to count apart (the floor's). */
    readonly #held = new Set<OwnTexture>();
    #uploaded = 0;

    constructor(device : GPUDevice) {
        this.#device = device;
    }

    get count() : number {
        return this.#live.size;
    }

    get bytes() : number {
        let bytes = 0;
        for (const own of this.#live) bytes += own.bytes;
        return bytes;
    }

    /** How many held pictures it keeps, and their bytes. */
    get heldCount() : number {
        return this.#held.size;
    }

    get heldBytes() : number {
        let bytes = 0;
        for (const own of this.#held) bytes += own.bytes;
        return bytes;
    }

    /** The bytes copied in since this was last asked. */
    takeUploaded() : number {
        const uploaded = this.#uploaded;
        this.#uploaded = 0;
        return uploaded;
    }

    /** A texture's own GPU texture, made or copied afresh if its picture changed. */
    find(texture : Texture, spot : PictureSpot) {
        const img = texture.img;
        let own = this.#entries.get(texture);
        if (own === undefined || own.version !== texture.version) {
            if (own !== undefined && (own.width !== img.width || own.height !== img.height)) {
                this.#letGo(own);
                own = undefined;
            }
            if (own === undefined) {
                own = this.#made(img.width, img.height);
                this.#entries.set(texture, own);
            }
            own.version = texture.version;
            this.#copy(img, own);
            if (texture.plane !== null) this.#copyPlane(texture.plane, own);
        }
        whole(own, spot);
    }

    /**
     * Copies a big picture from a sheet into a texture of its own, kept by its key: `x`, `y` its top left on the sheet,
     * `width` by `height` its size in pixels (the sheet's gutter isn't wanted: a texture of its own is clamped at its edge).
     */
    takeFromSheet(key : string, sheet : HeldSource, x : number, y : number, width : number, height : number, plane : HeldSource | null = null) {
        let own = this.#byKey.get(key);
        if (own !== undefined && (own.width !== width || own.height !== height)) {
            this.#letGo(own);
            own = undefined;
        }
        if (own === undefined) {
            own = this.#made(width, height);
            this.#byKey.set(key, own);
        }
        if (width <= 0 || height <= 0) return;
        this.#device.queue.copyExternalImageToTexture({ source: readable(sheet), origin: { x, y } }, { texture: own.texture, premultipliedAlpha: true }, { width, height });
        this.#uploaded += width * height * BYTES_PER_PIXEL;
        if (plane === null) return;
        this.#planeMade(own);
        this.#device.queue.copyExternalImageToTexture({ source: readable(plane), origin: { x, y } }, { texture: own.plane!, premultipliedAlpha: false }, { width, height });
        this.#uploaded += width * height * BYTES_PER_PIXEL;
    }

    /** Where the big picture taken from a sheet under `key` is; false if it isn't here. */
    findKey(key : string, spot : PictureSpot) : boolean {
        const own = this.#byKey.get(key);
        if (own === undefined) return false;
        whole(own, spot);
        return true;
    }

    /** Lets go of every picture taken from a sheet: the keys let go of. */
    forgetKeys() : string[] {
        const keys = [...this.#byKey.keys()];
        for (const own of this.#byKey.values()) this.#letGo(own);
        this.#byKey.clear();
        return keys;
    }

    /** The keys of every picture taken from a sheet. */
    get keys() : string[] {
        return [...this.#byKey.keys()];
    }

    /**
     * Copies a held picture's pixels in, into a texture of its own, and its companion plane's (`PlaneSource`) beside it if it has one:
     * its canvas may be handed back once the queue has done the copy.
     */
    hold(held : HeldPicture, source : HeldSource, plane : PlaneSource | null = null) {
        const own = this.#made(source.width, source.height);
        this.#entries.set(held, own);
        this.#held.add(own);
        this.#copy(source, own);
        if (plane !== null) this.#copyPlane(plane, own);
    }

    /** A companion plane into a texture of its own beside the picture's, as it is: straight, with no colour conversion. */
    #copyPlane(plane : PlaneSource, own : OwnTexture) {
        this.#planeMade(own);
        if (plane.width <= 0 || plane.height <= 0) return;
        this.#device.queue.copyExternalImageToTexture({ source: plane }, { texture: own.plane!, premultipliedAlpha: false }, { width: plane.width, height: plane.height });
        this.#uploaded += plane.width * plane.height * BYTES_PER_PIXEL;
    }

    /** Where a held picture is: false if it isn't held here (it was held on a device since lost, or let go of). */
    findHeld(held : HeldPicture, spot : PictureSpot) : boolean {
        const own = this.#entries.get(held);
        if (own === undefined) return false;
        whole(own, spot);
        return true;
    }

    /** A held picture's own texture with none of its pixels in yet: copied in a strip at a time (`copyRows`). */
    holdEmpty(held : HeldPicture) {
        const own = this.#made(held.width, held.height);
        this.#entries.set(held, own);
        this.#held.add(own);
    }

    /** Copies `rows` rows of a held picture's pixels in, from row `y` down. Nothing if it isn't held here (let go of, or held on a device since lost). */
    copyRows(held : HeldPicture, source : HeldSource, y : number, rows : number) {
        const own = this.#entries.get(held);
        if (own === undefined || source.width <= 0 || rows <= 0) return;
        this.#device.queue.copyExternalImageToTexture({ source: readable(source), origin: { x: 0, y } },
            { texture: own.texture, origin: { x: 0, y }, premultipliedAlpha: true }, { width: source.width, height: rows });
        this.#uploaded += source.width * rows * 4;
    }

    /** A texture's plane texture, made now if it has none. */
    #planeMade(own : OwnTexture) {
        if (own.plane !== null) return;
        own.plane = this.#device.createTexture({
            size: { width: Math.max(own.width, 1), height: Math.max(own.height, 1) },
            format: 'rgba8unorm',
            usage: TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST | TextureUse.RENDER_ATTACHMENT,
        });
        own.planeView = own.plane.createView({ dimension: '2d-array' });
        own.bindGroup = null;
    }

    #made(width : number, height : number) : OwnTexture {
        const made = this.#device.createTexture({
            size: { width: Math.max(width, 1), height: Math.max(height, 1) },
            format: 'rgba8unorm',
            usage: TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST | TextureUse.RENDER_ATTACHMENT,
        });
        const own = new OwnTexture(made, made.createView({ dimension: '2d-array' }), width, height);
        this.#live.add(own);
        return own;
    }

    #copy(source : HeldSource, own : OwnTexture) {
        if (source.width <= 0 || source.height <= 0) return;
        this.#device.queue.copyExternalImageToTexture({ source: readable(source) },{ texture: own.texture, premultipliedAlpha: true }, { width: source.width, height: source.height });
        this.#uploaded += own.bytes;
    }

    /** Lets go of a texture's or a held picture's own copy: it's no longer drawn. */
    release(key : Texture | HeldPicture) {
        const own = this.#entries.get(key);
        if (own === undefined) return;
        this.#entries.delete(key);
        this.#letGo(own);
    }

    #letGo(own : OwnTexture) {
        this.#live.delete(own);
        this.#held.delete(own);
        own.texture.destroy();
        own.plane?.destroy();
    }

    /** Every one let go. */
    reset() {
        for (const own of this.#live) {
            own.texture.destroy();
            own.plane?.destroy();
        }
        this.#live.clear();
        this.#held.clear();
        this.#byKey.clear();
        this.#entries = new WeakMap();
    }
}

/** The whole of a texture of its own, as where a picture is. */
function whole(own : OwnTexture, spot : PictureSpot) {
    spot.hasPlane = own.plane !== null;
    spot.binding = own;
    spot.layer = 0;
    spot.u0 = 0;
    spot.v0 = 0;
    spot.u1 = 1;
    spot.v1 = 1;
}
