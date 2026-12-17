import { describe, expect, it } from 'vitest';
import { InPlace } from './WasmHost';

/** A module's memory as asc lays a typed array out: its object at `pointer`, the data's start at +4 and its byte length at +8. */
function memoryWith(bytes : number) {
    const memory = { buffer: new ArrayBuffer(bytes) } as unknown as WebAssembly.Memory;
    const place = (pointer : number, start : number, byteLength : number) => {
        const view = new DataView(memory.buffer);
        view.setUint32(pointer + 4, start, true);
        view.setUint32(pointer + 8, byteLength, true);
    };
    return { memory, place };
}

describe('InPlace', () => {
    it('reads f32, i32, u32 and u8 arrays where they lie, as long as their data says', () => {
        const { memory, place } = memoryWith(256);
        place(0, 64, 16);
        place(16, 128, 3);
        new Float32Array(memory.buffer, 64, 4).set([1.5, 2, 3, 4]);
        new Uint8Array(memory.buffer, 128, 3).set([7, 8, 9]);
        const memoryNow = new InPlace(memory);
        expect([...memoryNow.f32(0)]).toEqual([1.5, 2, 3, 4]);
        expect(memoryNow.i32(0).length).toBe(4);
        expect(memoryNow.u32(0).byteOffset).toBe(64);
        expect([...memoryNow.u8(16)]).toEqual([7, 8, 9]);
    });

    it('keeps an array from read to read, and makes it again once its data moved or its length changed', () => {
        const { memory, place } = memoryWith(256);
        place(0, 64, 16);
        const memoryNow = new InPlace(memory);
        const first = memoryNow.f32(0);
        expect(memoryNow.f32(0)).toBe(first);
        place(0, 64, 32);
        const longer = memoryNow.f32(0);
        expect(longer).not.toBe(first);
        expect(longer.length).toBe(8);
        place(0, 128, 32);
        expect(memoryNow.f32(0).byteOffset).toBe(128);
    });

    it('forgets every array once the memory has grown', () => {
        const { memory, place } = memoryWith(256);
        place(0, 64, 4);
        const memoryNow = new InPlace(memory);
        const first = memoryNow.u8(0);
        const grown = new ArrayBuffer(512);
        new Uint8Array(grown).set(new Uint8Array(memory.buffer));
        (memory as unknown as { buffer : ArrayBuffer }).buffer = grown;
        const again = memoryNow.u8(0);
        expect(again).not.toBe(first);
        expect(again.buffer).toBe(grown);
    });
});
