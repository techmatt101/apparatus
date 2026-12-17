import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TrackingCanvas, trackingDocument } from '../testing/fakeCanvas';
import { sprite } from '../render/spriteCache';
import { spriteResolution } from '../render/resolution';
import { art } from './artRegistry';
import { pictureByKey } from './pictureRecords';
import { pictureRequest } from './PictureRequest';
import { paintSheet, SHEET_GUTTER } from './paintSheet';
import type { SheetPicture } from '../render/SheetPicture';

// The registry and the sprite cache are the module's, for every test here: each names its own art and keys.

beforeEach(() => {
    vi.stubGlobal('document', trackingDocument);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const paintNothing = () => {};
const scale = spriteResolution();

/** Art making three pictures of different sizes, under `name`. */
function threePictures(name : string) {
    return art(name, () => {
        sprite(`${name}-wide`, 30, 4, 0, paintNothing);
        sprite(`${name}-tall`, 5, 20, 2, paintNothing);
        sprite(`${name}-small`, 3, 3, 0, paintNothing);
    });
}

/** Each picture's box with its gutter: [left, top, right, bottom], in sheet pixels. */
const boxOf = (picture : SheetPicture) => [
    picture.x - SHEET_GUTTER, picture.y - SHEET_GUTTER, picture.x + picture.pixelWidth + SHEET_GUTTER, picture.y + picture.pixelHeight + SHEET_GUTTER,
];

describe('a request painted onto one sheet', () => {
    it('lays every picture the request makes on the sheet, their gutters inside it and none overlapping', () => {
        threePictures('test-sheet-place');
        const sheet = paintSheet(pictureRequest('test-sheet-place', []));
        expect(sheet.pictures.map((picture) => picture.key).sort()).toEqual(['test-sheet-place-small', 'test-sheet-place-tall', 'test-sheet-place-wide']);
        expect([sheet.canvas.width, sheet.canvas.height]).toEqual([sheet.width, sheet.height]);
        const boxes = sheet.pictures.map(boxOf);
        for (const [left, top, right, bottom] of boxes) {
            expect(left).toBeGreaterThanOrEqual(0);
            expect(top).toBeGreaterThanOrEqual(0);
            expect(right).toBeLessThanOrEqual(sheet.width);
            expect(bottom).toBeLessThanOrEqual(sheet.height);
        }
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i], b = boxes[j];
                const isApart = a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
                expect(isApart, `${sheet.pictures[i].key} and ${sheet.pictures[j].key}`).toBe(true);
            }
        }
    });

    it('says what each picture is and where its pixels lie', () => {
        threePictures('test-sheet-records');
        const sheet = paintSheet(pictureRequest('test-sheet-records', []));
        const tall = sheet.pictures.find((picture) => picture.key === 'test-sheet-records-tall')!;
        expect(tall).toMatchObject({ width: 5, height: 20, liftY: 2, pixelWidth: 5 * scale, pixelHeight: 20 * scale });
    });

    it('copies each picture with a gutter that repeats its edge: nine copies, from its own pixels', () => {
        art('test-sheet-gutter', () => sprite('test-sheet-gutter-pic', 3, 2, 0, paintNothing));
        const sheet = paintSheet(pictureRequest('test-sheet-gutter', []));
        const picture = sheet.pictures[0];
        const w = picture.pixelWidth, h = picture.pixelHeight, left = picture.x, top = picture.y;
        const label = (pictureByKey('test-sheet-gutter-pic')!.img as unknown as TrackingCanvas).label;
        const painted = (sheet.canvas as unknown as TrackingCanvas).painted;
        expect(painted.map((draw) => [draw.method, draw.image, draw.source, draw.dest])).toEqual([
            ['drawImage', label, [0, 0, w, h], [left, top, w, h]],
            ['drawImage', label, [0, 0, w, 1], [left, top - 1, w, 1]],
            ['drawImage', label, [0, h - 1, w, 1], [left, top + h, w, 1]],
            ['drawImage', label, [0, 0, 1, h], [left - 1, top, 1, h]],
            ['drawImage', label, [w - 1, 0, 1, h], [left + w, top, 1, h]],
            ['drawImage', label, [0, 0, 1, 1], [left - 1, top - 1, 1, 1]],
            ['drawImage', label, [w - 1, 0, 1, 1], [left + w, top - 1, 1, 1]],
            ['drawImage', label, [0, h - 1, 1, 1], [left - 1, top + h, 1, 1]],
            ['drawImage', label, [w - 1, h - 1, 1, 1], [left + w, top + h, 1, 1]],
        ]);
    });

    it('measures where each picture stands from its pixels, and says null where nothing is drawn', () => {
        const feet = art('test-sheet-base', () => {
            sprite('test-sheet-base-feet', 10, 10, 0, paintNothing);
            sprite('test-sheet-base-blank', 10, 10, 0, paintNothing);
        });
        feet();
        // Solid pixels 4 wide, ending 2 pixels above the bottom of a 20-pixel canvas.
        (pictureByKey('test-sheet-base-feet')!.img as unknown as TrackingCanvas).setAlpha(6, 14, 4, 4, 255);
        const sheet = paintSheet(pictureRequest('test-sheet-base', []));
        const byKey = new Map(sheet.pictures.map((picture) => [picture.key, picture]));
        expect(byKey.get('test-sheet-base-feet')!.base).toEqual({ centreX: (8 - 10) / scale, lift: 2 / scale, halfWidth: 2 / scale });
        expect(byKey.get('test-sheet-base-blank')!.base).toBeNull();
    });

    it('gives the same sheet when the request is asked for again, its pictures made before', () => {
        threePictures('test-sheet-again');
        const first = paintSheet(pictureRequest('test-sheet-again', []));
        const again = paintSheet(pictureRequest('test-sheet-again', []));
        expect(again.pictures).toEqual(first.pictures);
        expect([again.width, again.height]).toEqual([first.width, first.height]);
    });

    it('lists a picture another request made first, and lays the pictures out the same either way', () => {
        threePictures('test-sheet-shared');
        art('test-sheet-shared-one', () => sprite('test-sheet-shared-small', 3, 3, 0, paintNothing))();
        const sheet = paintSheet(pictureRequest('test-sheet-shared', []));
        expect(sheet.pictures.map((picture) => picture.key)).toEqual(['test-sheet-shared-tall', 'test-sheet-shared-wide', 'test-sheet-shared-small']);
    });

    it('gives a picture with no pixels a record and no copies', () => {
        art('test-sheet-empty', () => sprite('test-sheet-empty-pic', 0, 4, 0, paintNothing));
        const sheet = paintSheet(pictureRequest('test-sheet-empty', []));
        expect(sheet.pictures).toEqual([{ key: 'test-sheet-empty-pic', width: 0, height: 4, liftY: 0, x: 0, y: 0, pixelWidth: 0, pixelHeight: 8, base: null, measures: [], isTransient: false, hasPlane: false }]);
        expect((sheet.canvas as unknown as TrackingCanvas).painted).toEqual([]);
        expect([sheet.width, sheet.height]).toEqual([1, 1]);
    });

    it('fails as the art fails', () => {
        expect(() => paintSheet(pictureRequest('test-sheet-nowhere', []))).toThrow(/No art is named/);
    });
});
