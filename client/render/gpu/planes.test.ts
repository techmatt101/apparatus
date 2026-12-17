import { describe, expect, it } from 'vitest';
import { fakeGpuDevice } from '../../testing/fakeGpu';
import { DrawList } from '../draw/DrawList';
import { Space } from '../draw/Space';
import { Texture, type TextureSource } from '../Texture';
import { Batcher, InstanceAt, type PictureFinder } from './Batcher';
import type { SheetPicture } from '../SheetPicture';
import { GpuExecutor } from './GpuExecutor';
import type { GreyLook } from './GreyLook';

const WIDTH = 200, HEIGHT = 100;
const GREY : GreyLook = { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] };
const source = (width : number, height : number, label : string) => ({ width, height, label }) as unknown as TextureSource;

function painted(width : number, height : number, plane : boolean) : Texture {
    const texture = new Texture(source(width, height, 'colour'), width, height);
    if (plane) texture.plane = source(width, height, 'normals');
    return texture;
}

describe('a companion plane', () => {
    it('is copied in beside its picture as it is (straight), the picture premultiplied, and the sprite says it has one', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const list = new DrawList();
        list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        list.sprite(painted(20, 20, true), 0, 0, 20, 20);
        list.sprite(painted(20, 20, false), 0, 0, 20, 20);
        list.sprite(painted(1500, 1500, true), 0, 0, 20, 20);
        fake.gpu.clear();
        executor.play(list, WIDTH, HEIGHT);
        const copies = fake.gpu.writes.filter((write) => write.method === 'copyExternalImageToTexture');
        // An atlas picture is copied with its gutter: nine copies each; a big one's own texture, one each.
        expect(copies.filter((copy) => copy.isPremultiplied).length).toBe(9 + 9 + 1);
        expect(copies.filter((copy) => !copy.isPremultiplied).length).toBe(9 + 1);
    });

    it('is flagged on each sprite\'s instance from where its picture was found', () => {
        const withPlane = painted(10, 10, true), without = painted(10, 10, false);
        const finder : PictureFinder = {
            find: (picture, spot) => {
                spot.binding = {};
                spot.hasPlane = picture === withPlane;
                return true;
            },
            findMask: () => ({}),
        };
        const list = new DrawList();
        list.sprite(withPlane, 0, 0, 10, 10);
        list.sprite(without, 0, 0, 10, 10);
        const batcher = new Batcher();
        batcher.build(list, WIDTH, HEIGHT, finder);
        expect([0, 1].map((k) => batcher.instances[k * 32 + InstanceAt.C2 + 3])).toEqual([1, 0]);
    });

    it('goes with a held picture (a floor\'s normals), straight', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        fake.gpu.clear();
        executor.hold(source(64, 64, 'floor') as unknown as HTMLCanvasElement, () => {}, source(64, 64, 'floor normals'));
        expect(fake.gpu.writes.map((write) => write.isPremultiplied)).toEqual([true, false]);
    });

    it("comes from a request's plane sheet at the same place, for a picture that has one", () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const picture = (key : string, x : number, size : number, hasPlane : boolean) : SheetPicture => ({
            key, width: size, height: size, liftY: 0, x, y: 1, pixelWidth: size, pixelHeight: size, base: null, measures: [], isTransient: false, hasPlane,
        });
        fake.gpu.clear();
        executor.takeSheet(source(2000, 1200, 'sheet') as unknown as HTMLCanvasElement,
            [picture('lit', 1, 10, true), picture('plain', 13, 10, false), picture('big lit', 25, 1100, true)], () => {}, source(2000, 1200, 'planes') as unknown as HTMLCanvasElement);
        expect(fake.gpu.writes.map((write) => write.isPremultiplied)).toEqual([true, false, true, true, false]);
        // The atlas's: picture, plane, picture; the big one's own texture: picture, plane.
    });
});

describe('the executor\'s picture gate', () => {
    it('is every picture ready until a supply is given, and the supply once it is, read back as given', () => {
        const executor = new GpuExecutor(fakeGpuDevice(10, 10).device, { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] });
        expect(executor.pictures.isReady(painted(2, 2, false))).toBe(true);
        const supply = { isReady: () => false, baseOf: () => null };
        executor.pictures = supply;
        expect(executor.pictures).toBe(supply);
    });
});
