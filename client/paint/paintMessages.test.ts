import { describe, expect, it } from 'vitest';
import { FromPainter, type FromPainterMessage, ToPainter, type ToPainterMessage } from './paintMessages';

describe("the paint worker's messages", () => {
    it('are plain records that cross to a worker and back unchanged', () => {
        const request = { art: 'test-glow', args: ['255, 200, 150', 150, { look: [1, 2] }, null, true] };
        const toWorker : ToPainterMessage[] = [
            { kind: ToPainter.START, resolution: 2, fonts: 'https://fonts.example/css2?family=Baloo+2' },
            { kind: ToPainter.PAINT, id: 7, request, priority: 3 },
            { kind: ToPainter.CANCEL, id: 7 },
            { kind: ToPainter.RESOLUTION, resolution: 1.5 },
            { kind: ToPainter.PIECES, id: 8, work: { art: 'test-floor', data: { look: { tiles: new Uint8Array([1, 2]) }, lines: [] } }, priority: 2 },
        ];
        const fromWorker : FromPainterMessage[] = [
            { kind: FromPainter.READY, ms: 120 },
            { kind: FromPainter.FAILED, id: 7, error: "No art is named 'test-glow'" },
            { kind: FromPainter.FAILED, id: null, error: 'out of memory' },
            { kind: FromPainter.FILL, done: 3, total: 10, ms: 0 },
        ];
        for (const message of [...toWorker, ...fromWorker]) expect(structuredClone(message)).toEqual(message);
    });

    it('name each kind once', () => {
        expect(new Set(Object.values(ToPainter).filter((value) => typeof value === 'number')).size).toBe(6);
        expect(new Set(Object.values(FromPainter).filter((value) => typeof value === 'number')).size).toBe(7);
    });
});
