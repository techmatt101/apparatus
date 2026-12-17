import { describe, expect, it } from 'vitest';
import { canvas2dTouchesIn } from './canvas2d.scan.ts';

describe('the 2D canvas scanner', () => {
    const touches = (...lines : string[]) => canvas2dTouchesIn(lines.join('\n')).map((each) => `${each.line} ${each.what}`);

    it("finds getContext('2d'), a 2D context's type, Path2D and the project's context2d()", () => {
        expect(touches(
            "const ctx = canvas.getContext('2d');",
            'function paint(ctx : CanvasRenderingContext2D) {}',
            'let off : OffscreenCanvasRenderingContext2D | null = null;',
            'const path = new Path2D();',
            'const scratch = context2d(createCanvas(1, 1));',
        )).toEqual([
            "1 getContext('2d')",
            "2 a 2D context's type",
            "3 a 2D context's type",
            '4 Path2D',
            "5 context2d(), a canvas's 2D context",
        ]);
    });

    it("finds a 2D context's own calls and settings with its type left unsaid, once a line", () => {
        expect(touches(
            "new ArtSprite('knob', 0, 0, 8, 8, (ctx) => {",
            '    ctx.beginPath();',
            "    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 8, 8);",
            '    ctx.drawImage(face.img, 0, 0);',
            '});',
        )).toEqual([
            "2 a 2D context's drawing call",
            "3 a 2D context's drawing call",
            "4 a 2D context's drawing call",
        ]);
    });

    it('lets comments, strings, other contexts and comparisons through', () => {
        expect(touches(
            "// const ctx = canvas.getContext('2d');",
            "/** Drawn as `drawImage(` would, with a CanvasRenderingContext2D. */",
            "const words = 'Path2D fillRect(';",
            "const gpu = canvas.getContext('webgpu');",
            "if (look.fillStyle === 'none') skip();",
            'list.fill(LIGHT);',
        )).toEqual([]);
    });
});
