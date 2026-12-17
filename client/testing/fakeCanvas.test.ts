import { describe, expect, it } from 'vitest';
import { TrackingCanvas, trackingContext } from './fakeCanvas';

describe('trackingContext', () => {
    it('keeps the transform as a canvas does, saved and restored with the alpha, blend and fill', () => {
        const { context: ctx, painted } = trackingContext();
        ctx.setTransform(2, 0, 0, 2, 10, 20);
        ctx.save();
        ctx.translate(5, -3);
        ctx.rotate(Math.PI / 2);
        ctx.scale(-1, 3);
        ctx.globalAlpha = 0.5;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'red';
        ctx.fillRect(1, 2, 3, 4);
        ctx.restore();
        ctx.fillRect(0, 0, 1, 1);
        expect(painted[0].matrix.map((n) => Math.round(n * 1e9) / 1e9 + 0)).toEqual([0, -2, -6, 0, 20, 14]);
        expect([painted[0].alpha, painted[0].blend, painted[0].fill]).toEqual([0.5, 'lighter', 'red']);
        expect([painted[1].matrix, painted[1].alpha, painted[1].blend, painted[1].fill]).toEqual([[2, 0, 0, 2, 10, 20], 1, 'source-over', '#000000']);
    });

    it('records every form of drawImage as the whole of what is drawn from and where, with no -0', () => {
        const { context: ctx, take } = trackingContext();
        const image = new TrackingCanvas();
        image.label = 'pic';
        image.width = 8;
        image.height = 6;
        const source = image as unknown as HTMLCanvasElement;
        ctx.scale(-1, 1);
        ctx.scale(-1, 1);
        ctx.drawImage(source, 1, 2);
        ctx.drawImage(source, 1, 2, 4, 3);
        ctx.drawImage(source, 0, 0, 8, 6, 1, 2, 4, 3);
        ctx.drawImage(source, -0, 0, 8, 6, 1, 2, 4, 3);
        expect(take()).toEqual([
            'drawImage pic [0, 0, 8, 6] -> [1, 2, 8, 6] matrix [1, 0, 0, 1, 0, 0]',
            'drawImage pic [0, 0, 8, 6] -> [1, 2, 4, 3] matrix [1, 0, 0, 1, 0, 0]',
            'drawImage pic [0, 0, 8, 6] -> [1, 2, 4, 3] matrix [1, 0, 0, 1, 0, 0]',
            'drawImage pic [0, 0, 8, 6] -> [1, 2, 4, 3] matrix [1, 0, 0, 1, 0, 0]',
        ]);
    });

    it('keeps the path a fill fills, and how a gradient was made', () => {
        const { context: ctx, take } = trackingContext();
        const glow = ctx.createRadialGradient(1, 2, 0, 1, 2, 5);
        glow.addColorStop(0, 'white');
        glow.addColorStop(1, 'clear');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.ellipse(1, 2, 3, 4, 0, 0, 7);
        ctx.fill();
        expect(take()).toEqual(['fill ellipse(1, 2, 3, 4, 0, 0, 7) matrix [1, 0, 0, 1, 0, 0] fill radial(1, 2, 0, 1, 2, 5){0 white; 1 clear}']);
    });
});

describe('TrackingCanvas', () => {
    it('hands out one context, whose getImageData reads the pixels set on it', () => {
        const canvas = new TrackingCanvas();
        canvas.width = 4;
        canvas.height = 3;
        canvas.setAlpha(1, 1, 2, 2, 200);
        expect(canvas.getContext()).toBe(canvas.getContext());
        const read = canvas.getContext().getImageData(1, 1, 3, 2).data;
        expect([read[3], read[7], read[11], read[15], read[19], read[23]]).toEqual([200, 200, 0, 200, 200, 0]);
        canvas.width = 4;
        expect(canvas.getContext().getImageData(1, 1, 1, 1).data[3]).toBe(0);
    });
});
