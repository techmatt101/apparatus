import type { DataPicture } from '../../client/render/draw/DataPicture';
import type { LightFrameRecord } from '../contract/LightFrameRecord';
import type { LightFrame } from './LightFrame';

/**
 * The game's pictures of the remembered chunks' masks: a one-byte data picture (`DataFormat.R8`, `memorySize` a side) for
 * remembered chunk i of a record, known by its mask's id (`u32[memoryIdOffset + i]`) and copied again when its version
 * (`u32[memoryVersionOffset + i]`) moves on, over its bytes (`memoryMasks[i]` in the TypeScript build; wherever the game's host
 * finds them in a wasm build's memory).
 */
export interface MemoryMaskPictures {
    memoryMask(record : LightFrameRecord, i : number) : DataPicture;
}

/**
 * A `LightFrameRecord` (the sim's `LightFrameBuilder` writes one) as the `LightFrame` `HdrLighting` reads: its numbers read
 * where they lie, and its masks' pictures the game's (`MemoryMaskPictures`). One kept by the game; `read` the frame's record
 * before each paint (a wasm build's host hands one over its memory).
 */
export class RecordLightFrame implements LightFrame {
    readonly #masks : MemoryMaskPictures;
    #record : LightFrameRecord;

    constructor(record : LightFrameRecord, masks : MemoryMaskPictures) {
        this.#record = record;
        this.#masks = masks;
    }

    /** Reads this record from now on. */
    read(record : LightFrameRecord) {
        this.#record = record;
    }

    get f32() {
        return this.#record.f32;
    }

    get u32() {
        return this.#record.u32;
    }

    get lightOffset() {
        return this.#record.lightOffset;
    }

    get lightCount() {
        return this.#record.lightCount;
    }

    get hasGlow() {
        return this.#record.hasGlow;
    }

    get fanOffset() {
        return this.#record.fanOffset;
    }

    get fanFloats() {
        return this.#record.fanFloats;
    }

    get fanVersion() {
        return this.#record.fanVersion;
    }

    get fanFirstOffset() {
        return this.#record.fanFirstOffset;
    }

    get fanCountOffset() {
        return this.#record.fanCountOffset;
    }

    get shadowOffset() {
        return this.#record.shadowOffset;
    }

    get shadowFloats() {
        return this.#record.shadowFloats;
    }

    get shadowFirstOffset() {
        return this.#record.shadowFirstOffset;
    }

    get shadowCountOffset() {
        return this.#record.shadowCountOffset;
    }

    get memoryCount() {
        return this.#record.memoryCount;
    }

    get memoryOriginOffset() {
        return this.#record.memoryOriginOffset;
    }

    memoryMask(i : number) : DataPicture {
        return this.#masks.memoryMask(this.#record, i);
    }

    get viewLeft() {
        return this.#record.viewLeft;
    }

    get viewTop() {
        return this.#record.viewTop;
    }

    get zoom() {
        return this.#record.zoom;
    }

    get focusX() {
        return this.#record.focusX;
    }

    get focusY() {
        return this.#record.focusY;
    }
}
