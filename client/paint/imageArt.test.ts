import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TrackingCanvas, trackingDocument } from '../testing/fakeCanvas';
import { EngineArt, imagePictures, runRequest } from './artRegistry';
import { frameGrid, imageKey, imageOf, loadImages } from './imageArt';
import { paintSheet } from './paintSheet';
import { pictureByKey } from './pictureRecords';

// The decoded files, the registry and the sprite cache are the module's, for every test here: each names its own files.

beforeEach(() => {
    vi.stubGlobal('document', trackingDocument);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

/** A decoder handing back a labelled canvas of the size each file's name says (`…/<width>x<height>.png`). */
async function fakeDecode(url : string) {
    const [width, height] = /(\d+)x(\d+)\.png$/.exec(url)!.slice(1).map(Number);
    const canvas = new TrackingCanvas();
    canvas.width = width;
    canvas.height = height;
    canvas.label = url;
    return canvas as unknown as HTMLCanvasElement;
}

describe('pictures from an image file', () => {
    it('cuts a frame table row by row', () => {
        expect(frameGrid(60, 40, 20, 20)).toEqual([[0, 0, 20, 20], [20, 0, 20, 20], [40, 0, 20, 20], [0, 20, 20, 20], [20, 20, 20, 20], [40, 20, 20, 20]]);
    });

    it("are each frame of the file, as big in the world as in the file, painted from the file's pixels at its place", async () => {
        const url = 'test/sheet/60x20.png';
        await loadImages([url], fakeDecode);
        const frames = frameGrid(60, 20, 20, 20);
        const pictures = imagePictures(url, frames);
        expect(pictures.map((picture) => [picture.key, picture.width, picture.height])).toEqual(frames.map((frame) => [imageKey(url, frame), 20, 20]));
        const painted = (pictures[1].img as unknown as TrackingCanvas).painted;
        expect(painted.map((paint) => [paint.image, paint.source, paint.dest])).toEqual([[url, [20, 0, 20, 20], [0, 0, 20, 20]]]);
        expect(pictures[1].plane).toBeNull();
    });

    it('carry the plane file at the same place, and its sheet a plane sheet with each at its picture\'s place', async () => {
        const url = 'test/lit/40x10.png', planeUrl = 'test/lit_n/40x10.png';
        await loadImages([url, planeUrl], fakeDecode);
        const frames = frameGrid(40, 10, 20, 10);
        const pictures = imagePictures(url, frames, planeUrl);
        const plane = pictures[1].plane as unknown as TrackingCanvas;
        expect(plane.painted.map((paint) => [paint.image, paint.source])).toEqual([[planeUrl, [20, 0, 20, 10]]]);
        const sheet = paintSheet({ art: EngineArt.IMAGE, args: [url, frames, planeUrl] });
        expect(sheet.pictures.map((picture) => picture.hasPlane)).toEqual([true, true]);
        const planes = sheet.planes as unknown as TrackingCanvas;
        expect([planes.width, planes.height]).toEqual([sheet.width, sheet.height]);
        // Each plane drawn at its picture's place on the plane sheet (the first of nine copies with its gutter).
        const placed = planes.painted.filter((paint) => paint.source![2] === 20 && paint.source![3] === 10);
        expect(placed.map((paint) => paint.dest!.slice(0, 2)).sort()).toEqual(sheet.pictures.map((picture) => [picture.x, picture.y]).sort());
    });

    it('answer their request as data, wherever the art runs', async () => {
        const url = 'test/run/10x10.png';
        await loadImages([url], fakeDecode);
        const made = runRequest({ art: EngineArt.IMAGE, args: [url, [[0, 0, 10, 10]]] });
        expect(made).toEqual([imageKey(url, [0, 0, 10, 10])]);
        expect(pictureByKey(made[0])!.width).toBe(10);
    });

    it('say a file never loaded when one is painted', () => {
        expect(() => imagePictures('test/missing/4x4.png', [[0, 0, 4, 4]])).toThrow(/never loaded/);
    });

    it('hand a decoded file to art of the game\'s own, and say one never loaded', async () => {
        await loadImages(['test/own/3x5.png'], fakeDecode);
        expect(imageOf('test/own/3x5.png')).toMatchObject({ width: 3, height: 5, label: 'test/own/3x5.png' });
        expect(() => imageOf('test/own/never/1x1.png')).toThrow(/never loaded/);
    });

    it('decode a file once however often it is loaded', async () => {
        const decode = vi.fn(fakeDecode);
        await loadImages(['test/once/2x2.png'], decode);
        await loadImages(['test/once/2x2.png'], decode);
        expect(decode).toHaveBeenCalledTimes(1);
    });
});
