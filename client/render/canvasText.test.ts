import { describe, expect, it } from 'vitest';
import { createCanvasText, type InlineGlyph } from './canvasText';

/** A context that says what was written, each letter eight wide. */
function recordingContext(font = '700 20px sans-serif') {
    const written : Array<{ text : string; x : number }> = [];
    const ctx = {
        font, textAlign: 'left', textBaseline: 'middle',
        measureText: (text : string) => ({ width: [...text].length * 8 }),
        fillText: (text : string, x : number) => written.push({ text, x }),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, written };
}

describe('canvas text with glyphs for emojis', () => {
    it('asks for each emoji without its variation selector, draws the glyph it gets and leaves out the rest', () => {
        const asked : string[] = [];
        const drawn : Array<{ x : number; y : number; size : number }> = [];
        const star : InlineGlyph = (_ctx, x, y, size) => drawn.push({ x, y, size });
        const text = createCanvasText((emoji) => {
            asked.push(emoji);
            return emoji === '⭐' || emoji === '☀' ? star : undefined;
        });
        expect(text.canvasText('Hi ☀️ there 🥹')).toBe('Hi ☀️ there');
        expect(asked).toContain('☀');
        expect(asked).not.toContain('☀️');

        const { ctx, written } = recordingContext();
        text.fillCanvasText(ctx, 'ab ⭐ cd', 0, 50);
        expect(written).toEqual([{ text: 'ab ', x: 0 }, { text: ' cd', x: 24 + 23 }]);
        expect(drawn).toEqual([{ x: 24 + 23 / 2, y: 50 - 20 * 0.04, size: 23 }]);
        expect(text.measureCanvasText(ctx, 'ab ⭐ cd')).toBe(24 + 23 + 24);
        expect(text.wrapCanvasText(ctx, 'ab ⭐ ⭐', 60)).toEqual(['ab ⭐', '⭐']);
    });

    it('keeps each set of glyphs apart', () => {
        const glyph : InlineGlyph = () => {};
        const withStar = createCanvasText((emoji) => emoji === '⭐' ? glyph : undefined);
        const without = createCanvasText(() => undefined);
        expect(withStar.canvasText('a ⭐ b')).toBe('a ⭐ b');
        expect(without.canvasText('a ⭐ b')).toBe('a b');
    });
});
