import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listedBy } from '../testing/drawLog';
import { type LoggingCanvas, loggingDocument } from '../testing/canvasLog';
import { setArtResolution } from './resolution';
import { type PictureBox, TextPictures, type TextPictureLook } from './TextPictures';
import { TRANSIENT_MOST_SIDE, TransientTexture } from './TransientTexture';

/** Words as wide as they are long, ten units tall, round the middle of their bottom. */
class PlainLook implements TextPictureLook {
    readonly name = 'test-plain';
    readonly args : readonly string[];

    constructor(readonly ink : string) {
        this.args = [ink];
    }

    measure(_ctx : CanvasRenderingContext2D, words : string, box : PictureBox) {
        box.left = -words.length / 2;
        box.top = -10;
        box.width = words.length;
        box.height = 10;
    }

    paint(ctx : CanvasRenderingContext2D, words : string) {
        ctx.fillStyle = this.ink;
        ctx.fillText(words, 0, 0);
    }
}

const PINK = new PlainLook('#ff00ff');
const BLUE = new PlainLook('#0000ff');

describe('words as pictures', () => {
    beforeEach(() => {
        vi.stubGlobal('document', loggingDocument);
        setArtResolution(2, 1);
    });

    afterEach(() => {
        setArtResolution(2, 1);
        vi.unstubAllGlobals();
    });

    it('paints a look and its words once, as finely as sprites, and hands the same picture back while it is kept', () => {
        const pictures = new TextPictures(8, 1e9, 'test-words');
        const hello = pictures.picture(PINK, 'hello');
        expect(hello.texture).toBeInstanceOf(TransientTexture);
        expect(hello.texture.img.width).toBe(10);
        expect(hello.texture.img.height).toBe(20);
        expect(pictures.picture(PINK, 'hello')).toBe(hello);
        expect(pictures.picture(BLUE, 'hello')).not.toBe(hello);
        expect(pictures.painted).toBe(2);
        expect(pictures.count).toBe(2);
        expect(pictures.bytes).toBe(2 * 10 * 20 * 4);
    });

    it('draws a picture round the point it was painted round, scaled about it', () => {
        const pictures = new TextPictures(8, 1e9, 'test-words');
        const hello = pictures.picture(PINK, 'hello');
        const name = (hello.texture.img as unknown as LoggingCanvas).label;
        expect(listedBy((list) => {
            hello.draw(list, 100, 50);
            hello.draw(list, 100, 50, 0.5).alpha(0.25);
        })).toEqual([`sprite ${name} 97.5,40,5,10`, `sprite ${name} 98.75,45,2.5,5 a=0.25`]);
    });

    it('keeps at most so many, dropping the one used longest ago', () => {
        const pictures = new TextPictures(3, 1e9, 'test-words');
        for (const words of ['one', 'two', 'three']) pictures.picture(PINK, words);
        expect(pictures.newestFirst()).toEqual(['three', 'two', 'one']);
        // Used again: the newest.
        const one = pictures.picture(PINK, 'one');
        expect(pictures.newestFirst()).toEqual(['one', 'three', 'two']);
        pictures.picture(PINK, 'four');
        expect(pictures.newestFirst()).toEqual(['four', 'one', 'three']);
        expect(pictures.count).toBe(3);
        expect(pictures.picture(PINK, 'one')).toBe(one);
        // 'two' was dropped: asked for again, it's painted afresh.
        const painted = pictures.painted;
        pictures.picture(PINK, 'two');
        expect(pictures.painted).toBe(painted + 1);
        expect(pictures.newestFirst()).toEqual(['two', 'one', 'four']);
    });

    it('keeps within so many bytes, but never drops the picture just made, however big', () => {
        // Each word of five letters is 10 by 20 pixels: 800 bytes.
        const pictures = new TextPictures(100, 2000, 'test-words');
        pictures.picture(PINK, 'aaaaa');
        pictures.picture(PINK, 'bbbbb');
        expect(pictures.bytes).toBe(1600);
        pictures.picture(PINK, 'ccccc');
        expect(pictures.newestFirst()).toEqual(['ccccc', 'bbbbb']);
        expect(pictures.bytes).toBe(1600);
        pictures.picture(PINK, 'a long line of words that is over the bound alone');
        expect(pictures.count).toBe(1);
        expect(pictures.bytes).toBeGreaterThan(2000);
    });

    it('paints everything again when the sprites are painted at another resolution', () => {
        const pictures = new TextPictures(8, 1e9, 'test-words');
        const before = pictures.picture(PINK, 'hello');
        setArtResolution(3, 1);
        const after = pictures.picture(PINK, 'hello');
        expect(after).not.toBe(before);
        expect(after.texture.img.width).toBe(15);
        expect(after.texture.img.height).toBe(30);
        expect(pictures.count).toBe(1);
        // In world units, the same size.
        expect([after.box.width, after.box.height]).toEqual([5, 10]);
    });

    it('never paints a side bigger than the GPU keeps a picture, and rounds up to whole pixels without stretching', () => {
        const pictures = new TextPictures(8, 1e9, 'test-words');
        setArtResolution(4, 1);
        const long = pictures.picture(PINK, 'x'.repeat(400));
        expect(long.texture.img.width).toBeLessThanOrEqual(TRANSIENT_MOST_SIDE);
        expect(long.texture.img.width / long.box.width).toBeCloseTo(long.texture.img.height / long.box.height, 6);
        const odd = pictures.picture(PINK, 'abc');
        setArtResolution(2.5, 1);
        const rounded = pictures.picture(PINK, 'abc');
        expect(rounded).not.toBe(odd);
        // 3 by 10 units at 2.5: 7.5 pixels, painted 8 wide, so the box is 3.2 units.
        expect(rounded.texture.img.width).toBe(8);
        expect(rounded.box.width).toBeCloseTo(3.2, 6);
    });
});
