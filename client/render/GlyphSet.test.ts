import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listedBy } from '../testing/drawLog';
import { loggingDocument } from '../testing/canvasLog';
import { createCanvasText } from './canvasText';
import { rgb } from './draw/colour';
import { GlyphAlign, GlyphBaseline, GlyphLook, GlyphSet } from './GlyphSet';
import { setArtResolution } from './resolution';

/*
 * The logging canvas measures a glyph 0.55 of its font's size across: 6.6 at 12px. With an outline 3 wide
 * a glyph's picture reaches 2.5 past its advance on each side.
 */

const OUTLINED = new GlyphLook('800 12px sans-serif', '#ffffff', GlyphBaseline.ALPHABETIC, '#e66f9f', 3);
const PLAIN = new GlyphLook('800 10px sans-serif', '#ffffff', GlyphBaseline.MIDDLE, '', 0, true, true);

/** A request of its own for each set a test makes, so no two share their glyphs' keys. */
let requests = 0;
const testRequest = () => ({ art: 'test-glyphs', args: [requests++] });
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Each sprite line's x, to two places. */
const xs = (lines : readonly string[]) => lines.map((line) => Number(line.split(' ')[2].split(',')[0]).toFixed(2));

describe('numbers drawn glyph by glyph', () => {
    beforeEach(() => {
        vi.stubGlobal('document', loggingDocument);
        setArtResolution(2, 1);
    });

    afterEach(() => {
        setArtResolution(2, 1);
        vi.unstubAllGlobals();
    });

    it('places each glyph by the advances measured, every outline under every fill', () => {
        const set = new GlyphSet(OUTLINED, ['×', ...DIGITS], null, testRequest());
        const lines = listedBy((list) => set.begin().add('×').addNumber(12).draw(list, 100, 50));
        expect(lines).toHaveLength(6);
        // Three advances of 6.6, centred on 100: from 90.1; each picture starts 2.5 before its glyph.
        expect(xs(lines)).toEqual(['87.60', '94.20', '100.80', '87.60', '94.20', '100.80']);
        // The outlines first, then the fills: the same places, other pictures.
        const pictures = lines.map((line) => line.split(' ')[1]);
        expect(pictures[0]).not.toBe(pictures[3]);
        expect(new Set(pictures).size).toBe(6);
        expect(lines[0]).toMatchInlineSnapshot(`"sprite #8ea8dfd724ca75 87.6,33.1,12,28"`);
        expect(set.begin().addNumber(12).width()).toBeCloseTo(13.2, 6);
    });

    it('sets a run left, centred or right of its x, scaled about it, faded and tinted', () => {
        const set = new GlyphSet(PLAIN, DIGITS, null, testRequest());
        expect(xs(listedBy((list) => set.begin().addNumber(40).draw(list, 0, 0, GlyphAlign.LEFT)))).toEqual(['-1.00', '4.50']);
        expect(xs(listedBy((list) => set.begin().addNumber(40).draw(list, 0, 0, GlyphAlign.RIGHT)))).toEqual(['-12.00', '-6.50']);
        const scaled = listedBy((list) => set.begin().addNumber(7).draw(list, 10, 0, GlyphAlign.LEFT, 2, 0.5, rgb(0x8f84c9)));
        expect(scaled).toHaveLength(1);
        expect(scaled[0]).toMatch(/^sprite #\w+ 8,[-\d.]+,15,[\d.]+ tint=#8f84c9 a=0.5$/);
    });

    it('draws a new number from the glyphs it has: counting paints nothing more', () => {
        const set = new GlyphSet(OUTLINED, ['×', ...DIGITS], null, testRequest());
        listedBy((list) => set.begin().add('×').addNumber(1).draw(list, 0, 0));
        const painted = set.painted;
        // Every glyph is painted once, its fill and its outline.
        expect(painted).toBe(22);
        for (let count = 0; count < 1000; count += 37) listedBy((list) => set.begin().add('×').addNumber(count).draw(list, 0, 0));
        expect(set.painted).toBe(painted);
    });

    it('paints its glyphs again in place when the sprites are painted at another resolution', () => {
        const set = new GlyphSet(PLAIN, DIGITS, null, testRequest());
        const before = listedBy((list) => set.begin().addNumber(3).draw(list, 0, 0));
        setArtResolution(3, 1);
        const after = listedBy((list) => set.begin().addNumber(3).draw(list, 0, 0));
        expect(set.painted).toBe(20);
        expect(after[0].split(' ')[1]).not.toBe(before[0].split(' ')[1]);
    });

    it("draws an emoji glyph as the canvas text draws it, with no outline, at the icon's advance", () => {
        const drawn : string[] = [];
        const text = createCanvasText((emoji) => emoji === '🍰' ? (_ctx, x, y, size) => drawn.push(`${x.toFixed(2)},${y.toFixed(2)},${size.toFixed(2)}`) : undefined);
        const set = new GlyphSet(OUTLINED, ['🍰', ' ', '/', ...DIGITS], text, testRequest());
        const lines = listedBy((list) => set.begin().add('🍰').add(' ').addNumber(4).add('/').addNumber(10).draw(list, 0, 0, GlyphAlign.LEFT));
        // Five outlines (the space's is a picture too, of nothing), then six fills.
        expect(lines).toHaveLength(11);
        // The icon is 1.15 of the font's size across: 13.8.
        expect(xs(lines).slice(0, 2)).toEqual(['11.30', '17.90']);
        expect(drawn).toEqual(['6.90,-4.08,13.80']);
    });

    it('reads text a code point at a time, an emoji as one glyph, passing over a variation selector', () => {
        const text = createCanvasText((emoji) => emoji === '🍰' ? () => {} : undefined);
        const set = new GlyphSet(OUTLINED, ['🍰', ' ', '/', ...DIGITS], text, testRequest());
        const byText = listedBy((list) => set.begin().addText('🍰\ufe0f 4/10').draw(list, 0, 0));
        const byGlyph = listedBy((list) => set.begin().add('🍰').add(' ').add('4').add('/').addNumber(10).draw(list, 0, 0));
        expect(byText).toEqual(byGlyph);
        expect(() => set.begin().addText('4/10!')).toThrow(/No glyph !/);
    });

    it('says when it has no glyph for something', () => {
        const set = new GlyphSet(PLAIN, ['1'], null, testRequest());
        expect(() => set.begin().add('2')).toThrow(/No glyph 2/);
        expect(() => set.begin().addNumber(12)).toThrow(/No glyph 2/);
    });
});
