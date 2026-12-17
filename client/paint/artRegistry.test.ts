import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDocument } from '../testing/fakeCanvas';
import { ArtSprite } from '../render/ArtSprite';
import { sprite } from '../render/spriteCache';
import { Texture } from '../render/Texture';
import { answerRequest, art, EngineArt, fixedKeys, fixedRequest, pictureFor, registerArt, runRequest } from './artRegistry';
import { keyOf, pictureByKey, recordPicture, requestOf, requestOfKey, sourceOf } from './pictureRecords';
import { pictureRequest } from './PictureRequest';
import { currentRequest } from './requestContext';

// The registry is the module's, for every test here: each names its own art and keys.

beforeEach(() => {
    vi.stubGlobal('document', fakeDocument);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const paintNothing = () => {};

describe('the art registry', () => {
    it('answers a named art function\'s request round each call, and records it on the pictures made', () => {
        const dot = art('test-dot', (size : number) : Texture => {
            expect(currentRequest()).toEqual({ art: 'test-dot', args: [size] });
            return sprite(`test-dot-${size}`, size, size, 0, paintNothing);
        });
        const made = dot(4);
        expect(requestOf(made)).toEqual({ art: 'test-dot', args: [4] });
        expect(keyOf(made)).toBe('test-dot-4');
        expect(requestOfKey('test-dot-4')).toEqual({ art: 'test-dot', args: [4] });
        expect(currentRequest()).toBeNull();
    });

    it('records no request on a picture made outside any', () => {
        const made = sprite('test-loose', 2, 2, 0, paintNothing);
        expect(keyOf(made)).toBe('test-loose');
        expect(requestOf(made)).toBeNull();
        expect(() => sourceOf(made)).toThrow(/must have a request/);
    });

    it('refuses a second piece of art under one name', () => {
        registerArt('test-twice', paintNothing);
        expect(() => registerArt('test-twice', paintNothing)).toThrow(/Two pieces of art are named 'test-twice'/);
        expect(() => art('test-twice', paintNothing)).toThrow();
    });

    it("refuses a name the engine's own art answers to", () => {
        expect(() => registerArt(EngineArt.FIXED, paintNothing)).toThrow(/The art name 'fixed' is the engine's own/);
    });

    it('refuses to run a request for art it has no name for', () => {
        expect(() => runRequest(pictureRequest('test-nowhere', []))).toThrow(/No art is named 'test-nowhere'/);
        expect(() => runRequest(fixedRequest('test-no-such-key'))).toThrow(/No fixed art has the key/);
    });

    it('runs a request: the keys made for the first time, and none made already', () => {
        art('test-pair', (n : number) => {
            sprite(`test-pair-a-${n}`, 1, 1, 0, paintNothing);
            sprite(`test-pair-b-${n}`, 1, 1, 0, paintNothing);
        });
        expect(runRequest(pictureRequest('test-pair', [1]))).toEqual(['test-pair-a-1', 'test-pair-b-1']);
        expect(runRequest(pictureRequest('test-pair', [1]))).toEqual([]);
        expect(requestOf(pictureByKey('test-pair-b-1')!)).toEqual({ art: 'test-pair', args: [1] });
    });

    it('counts what a nested request made for the request round it too', () => {
        const inner = art('test-inner', () => sprite('test-inner-pic', 1, 1, 0, paintNothing));
        art('test-outer', () => {
            inner();
            sprite('test-outer-pic', 1, 1, 0, paintNothing);
        });
        expect(runRequest(pictureRequest('test-outer', []))).toEqual(['test-inner-pic', 'test-outer-pic']);
        // The inner picture is the inner request's: the innermost answers.
        expect(requestOfKey('test-inner-pic')).toEqual({ art: 'test-inner', args: [] });
    });

    it('records something made outside sprite() by its key and the request being answered, or one it is given', () => {
        const door = new Texture(fakeDocument.createElement() as unknown as HTMLCanvasElement, 4, 4);
        art('test-door', () => recordPicture('test-door-0', door))();
        expect(requestOf(door)).toEqual({ art: 'test-door', args: [] });
        const part = new Texture(fakeDocument.createElement() as unknown as HTMLCanvasElement, 4, 4);
        recordPicture('test-part', part, pictureRequest('test-parts', [2]));
        expect(sourceOf(part)).toEqual({ key: 'test-part', request: { art: 'test-parts', args: [2] } });
    });

    it('turns a source back into its picture, running its request if it was never made', () => {
        art('test-source', (n : number) => sprite(`test-source-${n}`, n, n, 0, paintNothing));
        const source = { key: 'test-source-3', request: pictureRequest('test-source', [3]) };
        const made = pictureFor(source);
        expect(made.width).toBe(3);
        expect(pictureFor(source)).toBe(made);
        expect(() => pictureFor({ key: 'test-source-elsewhere', request: pictureRequest('test-source', [5]) })).toThrow(/made no picture/);
    });
});

describe("a request's pictures (answerRequest)", () => {
    it('are every picture its art reaches, made now or before', () => {
        art('test-answer-pair', (n : number) => {
            sprite(`test-answer-a-${n}`, 1, 1, 0, paintNothing);
            sprite(`test-answer-b-${n}`, 1, 1, 0, paintNothing);
        });
        // One of them made first, by something else.
        sprite('test-answer-a-1', 1, 1, 0, paintNothing);
        expect(answerRequest(pictureRequest('test-answer-pair', [1]))).toEqual(['test-answer-a-1', 'test-answer-b-1']);
        expect(answerRequest(pictureRequest('test-answer-pair', [1]))).toEqual(['test-answer-a-1', 'test-answer-b-1']);
    });

    it('take in a fixed art sprite its art uses, made before or not', () => {
        const cane = new ArtSprite('test-answer-cane', 0, 0, 1, 1, paintNothing);
        art('test-answer-uses-cane', () => cane.texture());
        expect(answerRequest(pictureRequest('test-answer-uses-cane', []))).toEqual(['test-answer-cane']);
        expect(answerRequest(pictureRequest('test-answer-uses-cane', []))).toEqual(['test-answer-cane']);
    });

    it('take in an art sprite made inside the request before, which its art now finds in its own map', () => {
        const kept = new Map<number, ArtSprite>();
        const bubble = art('test-answer-bubble', (width : number) : ArtSprite => {
            let made = kept.get(width);
            if (made === undefined) kept.set(width, made = new ArtSprite(`test-answer-bubble-${width}`, 0, 0, width, 1, paintNothing));
            return made;
        });
        // Made on the page, its picture not yet painted.
        bubble(3);
        expect(answerRequest(pictureRequest('test-answer-bubble', [3]))).toEqual(['test-answer-bubble-3']);
        expect(answerRequest(pictureRequest('test-answer-bubble', [3]))).toEqual(['test-answer-bubble-3']);
    });

    it('take in what a picture drew as it was painted, when it is handed back again', () => {
        art('test-answer-plate', () => sprite('test-answer-plate', 2, 2, 0, () => {
            sprite('test-answer-spoon', 1, 1, 0, paintNothing);
        }));
        expect(answerRequest(pictureRequest('test-answer-plate', []))).toEqual(['test-answer-spoon', 'test-answer-plate']);
        expect(answerRequest(pictureRequest('test-answer-plate', [])).sort()).toEqual(['test-answer-plate', 'test-answer-spoon']);
    });

    it("leave out a source's pictures, made by its own request, made now or before", () => {
        art('test-answer-face', () => sprite('test-answer-face', 1, 1, 0, paintNothing));
        const source = { key: 'test-answer-face', request: pictureRequest('test-answer-face', []) };
        art('test-answer-circled', () => sprite('test-answer-circled', 2, 2, 0, () => {
            pictureFor(source);
        }));
        expect(answerRequest(pictureRequest('test-answer-circled', []))).toEqual(['test-answer-circled']);
        expect(answerRequest(pictureRequest('test-answer-circled', []))).toEqual(['test-answer-circled']);
        // runRequest still counts what the source's request made the first time round.
        expect(requestOfKey('test-answer-face')).toEqual({ art: 'test-answer-face', args: [] });
    });

    it('cost nothing to note outside a request: a picture handed back in a frame reaches no list', () => {
        const loose = sprite('test-answer-loose', 1, 1, 0, paintNothing);
        expect(sprite('test-answer-loose', 1, 1, 0, paintNothing)).toBe(loose);
        art('test-answer-after', () => sprite('test-answer-after', 1, 1, 0, paintNothing));
        expect(answerRequest(pictureRequest('test-answer-after', []))).toEqual(['test-answer-after']);
    });
});

describe('fixed art', () => {
    it('is an art sprite made outside any request, found by its key alone', () => {
        const fixed = new ArtSprite('test-fixed', 0, 0, 3, 2, paintNothing);
        expect(fixed.request).toEqual({ art: EngineArt.FIXED, args: ['test-fixed'] });
        expect(fixedKeys()).toContain('test-fixed');
        expect(runRequest(fixedRequest('test-fixed'))).toEqual(['test-fixed']);
        expect(requestOf(fixed.texture())).toEqual(fixedRequest('test-fixed'));
    });

    it('may not share its key with another', () => {
        new ArtSprite('test-fixed-twice', 0, 0, 1, 1, paintNothing);
        expect(() => new ArtSprite('test-fixed-twice', 0, 0, 1, 1, paintNothing)).toThrow(/Two fixed pieces of art have the key 'test-fixed-twice'/);
    });

    it('is not what an art sprite made inside a request is: that belongs to the request, and running it paints it', () => {
        let made : ArtSprite | null = null;
        const bubble = art('test-bubble', (width : number) : ArtSprite => made = new ArtSprite(`test-bubble-${width}`, 0, 0, width, 1, paintNothing));
        bubble(6);
        expect(made!.request).toEqual({ art: 'test-bubble', args: [6] });
        expect(fixedKeys()).not.toContain('test-bubble-6');
        // Made again under the same request, it is no error: two art sprites may share a key when a request makes them.
        bubble(6);
        // Its picture, made later outside any request, is still the request's.
        expect(requestOf(made!.texture())).toEqual({ art: 'test-bubble', args: [6] });
        // Running a request paints the art sprites made while it runs.
        expect(runRequest(pictureRequest('test-bubble', [7]))).toEqual(['test-bubble-7']);
    });
});
