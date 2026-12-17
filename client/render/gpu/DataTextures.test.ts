import { describe, expect, it } from 'vitest';
import { fakeGpu } from '../../testing/fakeGpu';
import { DataFormat, DataPicture } from '../draw/DataPicture';
import { DataTextures } from './DataTextures';

function textures() {
    const gpu = fakeGpu();
    const made = new DataTextures(gpu.device, {} as GPUBindGroupLayout, () => ({}) as GPUBindGroup);
    return { gpu, made };
}

describe('a data picture on the GPU', () => {
    it('of one byte a pixel is an r8 texture, a quarter the bytes', () => {
        const { gpu, made } = textures();
        const mask = new DataPicture(8, 4, { format: DataFormat.R8 });
        expect(mask.pixels.length).toBe(32);
        made.find(mask);
        expect(gpu.textures.at(-1)!.format).toBe('r8unorm');
        expect(made.bytes).toBe(32);
    });

    it('kept elsewhere is read from there afresh whenever the version it says moves on, and only then', () => {
        const { gpu, made } = textures();
        let memory = new Uint8Array(16);
        let version = 0, reads = 0;
        const mask = new DataPicture(4, 4, {
            format: DataFormat.R8,
            pixels: () => {
                reads++;
                return memory;
            },
            version: () => version,
        });
        expect(mask.pixels.length).toBe(0);
        made.find(mask);
        made.find(mask);
        expect(reads).toBe(1);
        memory = new Uint8Array(16);
        version++;
        made.find(mask);
        expect(reads).toBe(2);
        expect(gpu.writes.filter((write) => write.method === 'writeTexture')).toHaveLength(2);
    });

    it('says where its pixels are and their version together, or neither', () => {
        expect(() => new DataPicture(1, 1, { pixels: () => new Uint8Array(4) })).toThrow();
    });
});
