import { afterEach, describe, expect, it, vi } from 'vitest';
import { DebugShapeList } from '../../contract/frame/DebugShapeList';
import { DebugOverlay, drawDebugShapes } from './DebugOverlay';

/** A 2D context that notes what's drawn, with the colour and alpha it's drawn in. */
function recording() {
    const calls : string[] = [];
    const ctx = {
        lineWidth: 0, font: '', globalAlpha: 1, strokeStyle: '', fillStyle: '',
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        closePath: () => calls.push('closePath'),
        arc: (x : number, y : number, r : number, from : number, to : number) => calls.push(`arc ${x} ${y} ${r} ${from} ${to.toFixed(2)}`),
        moveTo: (x : number, y : number) => calls.push(`moveTo ${x} ${y}`),
        lineTo: (x : number, y : number) => calls.push(`lineTo ${x} ${y}`),
        strokeRect: (x : number, y : number, w : number, h : number) => calls.push(`strokeRect ${x} ${y} ${w} ${h}`),
        fillRect: (x : number, y : number, w : number, h : number) => calls.push(`fillRect ${x} ${y} ${w} ${h} ${ctx.fillStyle} ${ctx.globalAlpha}`),
        fillText: (text : string, x : number, y : number) => calls.push(`fillText ${text} ${x} ${y}`),
        stroke: () => calls.push(`stroke ${ctx.strokeStyle} ${ctx.globalAlpha}`),
        fill: () => calls.push(`fill ${ctx.fillStyle} ${ctx.globalAlpha}`),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('drawing debug shapes', () => {
    it('strokes, fills and writes each shape in its colour and alpha, in the order said', () => {
        const shapes = new DebugShapeList();
        shapes.use(0xff0000, 0.5).circle(1, 2, 3);
        shapes.use(0x0000ff).dot(4, 5, 1);
        shapes.box(0, 0, 10, 20);
        shapes.line(1, 1, 2, 2);
        shapes.cone(0, 0, 5, 0, 1);
        shapes.marker(10, 10, 4);
        shapes.label(7, 8, 'seen');
        const { ctx, calls } = recording();
        drawDebugShapes(ctx, shapes, 2);
        expect(ctx.lineWidth).toBe(2);
        expect(calls).toEqual([
            'arc 1 2 3 0 6.28', 'stroke #ff0000 0.5',
            'arc 4 5 1 0 6.28', 'fill #0000ff 1',
            'strokeRect 0 0 10 20',
            'moveTo 1 1', 'lineTo 2 2', 'stroke #0000ff 1',
            'moveTo 0 0', 'arc 0 0 5 0 1.00', 'closePath', 'stroke #0000ff 1',
            'fillRect 8 8 4 4 #0000ff 1',
            'fillText seen 7 8',
        ]);
    });
});

describe('the debug overlay', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lies over the game\'s canvas wherever the page puts it, as many pixels and as big, drawn by the GPU', () => {
        const contexts : unknown[][] = [];
        const overlay = { className: '', width: 0, height: 0, style: { cssText: '', width: '', height: '', left: '', top: '' }, getContext: (...asked : unknown[]) => { contexts.push(asked); return {}; } };
        vi.stubGlobal('document', { createElement: () => overlay });
        const game = {
            width: 2400, height: 1300, style: { width: '1200px', height: '650px' },
            getBoundingClientRect: () => ({ left: 8, top: 16 }),
            after: () => {},
        } as unknown as HTMLCanvasElement;
        new DebugOverlay(game, { drawWorld: () => {}, drawScreen: () => {} });
        expect([overlay.width, overlay.height, overlay.style.width, overlay.style.height, overlay.style.left, overlay.style.top])
            .toEqual([2400, 1300, '1200px', '650px', '8px', '16px']);
        expect(contexts).toEqual([['2d']]);
    });
});
