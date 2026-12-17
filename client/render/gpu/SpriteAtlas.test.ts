import { describe, expect, it } from 'vitest';
import { Texture } from '../Texture';
import { PictureSpot } from './Batcher';
import { IDLE_FRAMES, SpriteAtlas, WhenFull } from './SpriteAtlas';

/** A device that makes textures of nothing and counts what's copied into them, by the picture copied from. */
function fakeDevice() {
    const copies : unknown[] = [];
    /** Every copy of a whole picture, and the page it went to. */
    const wholes : { source : unknown; page : number }[] = [];
    let made = 0;
    const device = {
        createTexture: (descriptor : GPUTextureDescriptor) => {
            made++;
            return { descriptor, destroy: () => {}, createView: () => ({}) };
        },
        createCommandEncoder: () => ({ copyTextureToTexture: () => {}, finish: () => ({}) }),
        queue: {
            copyExternalImageToTexture: (source : { source : { width : number; height : number }; origin : { x : number; y : number } },
                destination : { origin : { x : number; y : number; z : number } }, size : { width : number; height : number }) => {
                // One copy of the whole picture, then eight of its edges into the gutter: count the first.
                if (source.origin.x === 0 && source.origin.y === 0 && !copies.includes(source.source)) copies.push(source.source);
                if (size.width === source.source.width && size.height === source.source.height) wholes.push({ source: source.source, page: destination.origin.z });
            },
            submit: () => {},
        },
    };
    return { device: device as unknown as GPUDevice, copies, wholes, textures: () => made };
}

/** A picture `size` pixels square. */
function picture(size : number) : Texture {
    return new Texture({ width: size, height: size } as HTMLCanvasElement, size, size);
}

describe('a bounded atlas of pictures that come and go', () => {
    it('places pictures on its pages and finds one again without copying it', () => {
        const { device, copies } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 2, WhenFull.START_AGAIN);
        const spot = new PictureSpot();
        const a = picture(30);
        atlas.find(a, spot);
        atlas.find(a, spot);
        expect(copies).toHaveLength(1);
        expect(spot.binding).toBe(atlas);
        expect([spot.u0, spot.v0]).toEqual([1 / 64, 1 / 64]);
        expect(atlas.pages).toBe(1);
    });

    it('takes a page more for a frame when its pages are full, then starts again empty as the next frame begins', () => {
        const { device, copies } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 2, WhenFull.START_AGAIN);
        const spot = new PictureSpot();
        // Each picture with its gutter is 62 square: one to a page.
        const pictures = [picture(60), picture(60), picture(60)];
        for (const each of pictures) atlas.find(each, spot);
        expect(atlas.pages).toBe(3);
        expect(spot.layer).toBe(2);
        expect(atlas.bytes).toBe(3 * 64 * 64 * 4);
        // Within the frame, every picture placed keeps its place.
        atlas.find(pictures[0], spot);
        expect(spot.layer).toBe(0);
        const generation = atlas.generation;
        atlas.beginFrame();
        expect(atlas.fullRestarts).toBe(1);
        expect(atlas.pages).toBe(0);
        expect(atlas.bytes).toBe(0);
        expect(atlas.generation).toBeGreaterThan(generation);
        // What's still drawn is copied in afresh.
        atlas.find(pictures[2], spot);
        expect(spot.layer).toBe(0);
        expect(copies.filter((copied) => copied === pictures[2].img)).toHaveLength(1);
        atlas.beginFrame();
        expect(atlas.fullRestarts).toBe(1);
        expect(atlas.pages).toBe(1);
    });

});

/** Frames begun one after another, drawing `drawn` in each. */
function frames(atlas : SpriteAtlas, count : number, drawn : Texture[]) {
    const spot = new PictureSpot();
    for (let i = 0; i < count; i++) {
        atlas.beginFrame();
        for (const each of drawn) atlas.find(each, spot);
    }
}

describe('the sprites\' atlas, bounded by emptying idle pages', () => {
    it('never starts again, and takes a page more past its bound for what one frame draws', () => {
        const { device } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 3);
        const spot = new PictureSpot();
        atlas.beginFrame();
        for (let i = 0; i < 5; i++) atlas.find(picture(60), spot);
        atlas.beginFrame();
        expect(atlas.pages).toBe(5);
        expect(atlas.fullRestarts).toBe(0);
        expect(atlas.pagesEmptied).toBe(0);
    });

    it('grows its texture a page at a time, as pages are wanted', () => {
        const { device, textures } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 3);
        frames(atlas, 1, [picture(60)]);
        expect(atlas.bytes).toBe(64 * 64 * 4);
        frames(atlas, 1, [picture(60)]);
        expect(atlas.bytes).toBe(2 * 64 * 64 * 4);
        expect(textures()).toBe(2);
    });

    it('puts a new picture with what is drawn now, not in the room left on a page gone quiet', () => {
        const { device, wholes } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 3);
        // A slot of 32 square: four to a page.
        const old = picture(30), now = picture(30);
        frames(atlas, 1, [old]);
        frames(atlas, 5, []);
        frames(atlas, 1, [now]);
        expect(wholes.map((copy) => copy.page)).toEqual([0, 1]);
        // Drawn together with what's on page 0, it goes there.
        const together = picture(30);
        frames(atlas, 1, [old, together]);
        expect(wholes[2].page).toBe(0);
    });

    it('at its bound empties the page drawn from longest ago once it has been idle a while, and copies its pictures in again only if they are drawn again', () => {
        const { device, wholes } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 2);
        const [a, b, c, d] = [picture(60), picture(60), picture(60), picture(60)];
        frames(atlas, 1, [a]);
        frames(atlas, 10, [b]);
        frames(atlas, 1, [c]);
        // Neither page idle long enough: a page more, past the bound.
        expect(atlas.pages).toBe(3);
        expect(atlas.pagesEmptied).toBe(0);
        frames(atlas, IDLE_FRAMES, [c]);
        // a's page (0) and b's (1) are idle now: a's, drawn from longer ago, is emptied for d.
        frames(atlas, 1, [d]);
        expect(atlas.pagesEmptied).toBe(1);
        expect(atlas.pages).toBe(3);
        expect(wholes[wholes.length - 1]).toEqual({ source: d.img, page: 0 });
        expect(atlas.pictures).toBe(3);
        // a drawn again: copied in again, to b's page, idle and emptied in its turn.
        frames(atlas, 1, [a]);
        expect(wholes[wholes.length - 1]).toEqual({ source: a.img, page: 1 });
        expect(atlas.pagesEmptied).toBe(2);
        expect(atlas.pictures).toBe(3);
        expect(atlas.usedBytes).toBe(3 * 62 * 62 * 4);
        // Found again with nothing changed: no copy.
        const copied = wholes.length;
        frames(atlas, 1, [a, c, d]);
        expect(wholes.length).toBe(copied);
    });

    it('leaves a slot behind for a picture repainted at another size, and takes it back with its page', () => {
        const { device } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 1);
        const repainted = picture(30), other = picture(60);
        frames(atlas, 1, [repainted]);
        repainted.img = { width: 20, height: 20 } as HTMLCanvasElement;
        frames(atlas, 1, [repainted]);
        expect(atlas.leftBehind).toBe(1);
        expect(atlas.pictures).toBe(1);
        expect(atlas.usedBytes).toBe(22 * 22 * 4);
        frames(atlas, IDLE_FRAMES + 1, []);
        frames(atlas, 1, [other]);
        expect(atlas.pagesEmptied).toBe(1);
        expect(atlas.pages).toBe(1);
        expect(atlas.pictures).toBe(1);
        expect(atlas.usedBytes).toBe(62 * 62 * 4);
    });
});

describe("pictures taken from the paint worker's sheets", () => {
    it('copies each in once, gutter and all, finds it by its key, and says when an emptied page lost it', () => {
        const { device, wholes } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 1);
        const lost : string[] = [];
        atlas.onLost = (keys) => lost.push(...keys);
        const sheet = { width: 100, height: 100 } as HTMLCanvasElement;
        atlas.beginFrame();
        atlas.takeFromSheet('vase', sheet, 1, 1, 60, 60);
        // One copy: the picture and its gutter, as they lie on the sheet.
        expect(wholes).toHaveLength(0);
        const spot = new PictureSpot();
        expect(atlas.findKey('vase', spot)).toBe(true);
        expect([spot.u0, spot.v0, spot.u1, spot.v1]).toEqual([1 / 64, 1 / 64, 61 / 64, 61 / 64]);
        expect(atlas.findKey('chair', spot)).toBe(false);
        // Idle long enough, its page is emptied for a picture of a texture's own: the vase is lost, and told.
        frames(atlas, IDLE_FRAMES + 1, []);
        frames(atlas, 1, [picture(60)]);
        expect(lost).toEqual(['vase']);
        expect(atlas.findKey('vase', spot)).toBe(false);
    });

    it('tells every key it held as it starts again', () => {
        const { device } = fakeDevice();
        const atlas = new SpriteAtlas(device, 64, 3);
        const lost : string[] = [];
        atlas.onLost = (keys) => lost.push(...keys);
        const sheet = { width: 100, height: 100 } as HTMLCanvasElement;
        atlas.takeFromSheet('a', sheet, 1, 1, 10, 10);
        atlas.takeFromSheet('b', sheet, 13, 1, 10, 10);
        atlas.reset();
        expect(lost).toEqual(['a', 'b']);
    });
});
