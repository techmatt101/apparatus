import { TextureUse } from './gpuFlags';
import { DataFormat, type DataPicture } from '../draw/DataPicture';

/*
 * The data pictures on the GPU (masks a sprite is greyed by, or pictures drawn as sprites): each a small
 * texture of its own, written from its pixels (`writeTexture`, no canvas) the first time it's drawn and
 * again whenever its `version` has moved on, with the bind group that binds it as a mask and, made the
 * first time it's drawn as a picture, the one that binds it as one. Kept until `release`d (or `reset`).
 */


/** A data picture's texture, the bind group binding it as a mask, and which version of its pixels it holds. */
export class DataTexture {
    version = -1;
    /** The bind group binding it as a picture, once it's been drawn as one. */
    asPicture : GPUBindGroup | null = null;

    constructor(readonly texture : GPUTexture, readonly group : GPUBindGroup, readonly width : number, readonly height : number, readonly bytesPerPixel : number) {}

    get bytes() : number {
        return this.width * this.height * this.bytesPerPixel;
    }
}

export class DataTextures {
    readonly #device : GPUDevice;
    readonly #layout : GPUBindGroupLayout;
    /** The bind group binding a texture array's view as a picture (with a flat companion plane). */
    readonly #asPicture : (view : GPUTextureView) => GPUBindGroup;
    #entries = new WeakMap<DataPicture, DataTexture>();
    readonly #live = new Set<DataTexture>();
    #uploaded = 0;

    /** `layout` binds one texture as a mask, `asPicture` one as a picture (a texture array of one layer). */
    constructor(device : GPUDevice, layout : GPUBindGroupLayout, asPicture : (view : GPUTextureView) => GPUBindGroup) {
        this.#device = device;
        this.#layout = layout;
        this.#asPicture = asPicture;
    }

    /** The bind group binding a data picture's texture as a picture (a sprite's), made the first time it's asked for. */
    pictureGroup(data : DataTexture) : GPUBindGroup {
        data.asPicture ??= this.#asPicture(data.texture.createView({ dimension: '2d-array' }));
        return data.asPicture;
    }

    get count() : number {
        return this.#live.size;
    }

    get bytes() : number {
        let bytes = 0;
        for (const data of this.#live) bytes += data.bytes;
        return bytes;
    }

    /** The bytes written since this was last asked. */
    takeUploaded() : number {
        const uploaded = this.#uploaded;
        this.#uploaded = 0;
        return uploaded;
    }

    /** A data picture's texture, made, or written afresh if its pixels changed. */
    find(picture : DataPicture) : DataTexture {
        let data = this.#entries.get(picture);
        if (data === undefined) {
            const texture = this.#device.createTexture({
                size: { width: picture.width, height: picture.height },
                format: picture.format === DataFormat.R8 ? 'r8unorm' : 'rgba8unorm',
                usage: TextureUse.TEXTURE_BINDING | TextureUse.COPY_DST,
            });
            const group = this.#device.createBindGroup({ layout: this.#layout, entries: [{ binding: 0, resource: texture.createView() }] });
            data = new DataTexture(texture, group, picture.width, picture.height, picture.bytesPerPixel);
            this.#entries.set(picture, data);
            this.#live.add(data);
        }
        const version = picture.version;
        if (data.version !== version) {
            data.version = version;
            // A queue's writeTexture has no row alignment to keep, unlike a copy from a buffer.
            this.#device.queue.writeTexture({ texture: data.texture }, picture.readPixels() as AllowSharedBufferSource, { bytesPerRow: picture.width * picture.bytesPerPixel },
                { width: picture.width, height: picture.height });
            this.#uploaded += data.bytes;
        }
        return data;
    }

    /** Lets go of a data picture's texture: it's no longer drawn. */
    release(picture : DataPicture) {
        const data = this.#entries.get(picture);
        if (data === undefined) return;
        this.#entries.delete(picture);
        this.#live.delete(data);
        data.texture.destroy();
    }

    reset() {
        for (const data of this.#live) data.texture.destroy();
        this.#live.clear();
        this.#entries = new WeakMap();
    }
}
