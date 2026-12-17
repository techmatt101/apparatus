import { describe, expect, it } from 'vitest';
import { matches } from './architecture.scan.ts';
import { canvas2dTouchesIn } from './canvas2d.scan.ts';
import { CANVAS_2D_ALLOWED, canvas2dProblemsIn, excuses, MAGIC_EXCEPTIONS, magicStringsIn, mayTouchCanvas2d, unexcusedMagicIn } from './engineTables.ts';

// The linter holds each file (`apparatus/no-canvas-2d`, `apparatus/no-magic-strings`). What needs the whole engine stays
// here: that every place and exception in the tables still holds something, so the lists only shrink.

/** Every .ts file of the engine but its tools and packages, by its path from the engine's root. */
const SOURCES = new Map(
    Object.entries(
        import.meta.glob<string>(['../../**/*.ts', '!../../node_modules/**', '!../../tools/**'], { query: '?raw', import: 'default', eager: true }),
    ).map(([path, source]) => [path.replace(/^\.\.\/\.\.\//, ''), source]),
);

describe('a 2D canvas in the engine', () => {
    it('is touched only where the table allows', () => {
        const touched = [...SOURCES].flatMap(([file, source]) => canvas2dProblemsIn(file, source).map((each) => `${file}:${each.line}`));
        expect(touched).toEqual([]);
    });

    it('keeps no place in the table where no file touches one', () => {
        const idle = CANVAS_2D_ALLOWED.filter((place) =>
            ![...SOURCES].some(([file, source]) => matches(place.files, file) && canvas2dTouchesIn(source).length > 0));
        expect(idle.map((place) => place.files.join(', ')), 'Remove these from CANVAS_2D_ALLOWED in tools/lint/engineTables.ts.').toEqual([]);
    });

    it('is the painting helpers, the debug view, the dev pages, tests and tools; not the renderer or the shell', () => {
        for (const file of ['client/render/canvasText.ts', 'client/debug/DebugOverlay.ts', 'client/devPages/runDrawGallery.ts',
            'client/testing/fakeCanvas.ts', 'client/render/canvas2d.test.ts', 'tools/drawShots/png.ts']) {
            expect(mayTouchCanvas2d(file), file).toBe(true);
        }
        for (const file of ['client/render/Renderer.ts', 'client/shell/GameShell.ts', 'client/chunks/ChunkBitmaps.ts', 'sim/core/Entity.ts']) {
            expect(mayTouchCanvas2d(file), file).toBe(false);
        }
        expect(canvas2dProblemsIn('client/shell/GameShell.ts', "const ctx = canvas.getContext('2d');").map((each) => each.line)).toEqual([1]);
    });
});

describe('magic strings in the engine', () => {
    it('are each excused', () => {
        const found = [...SOURCES].flatMap(([file, source]) => unexcusedMagicIn(file, source).map((each) => `${file}:${each.line} '${each.value}'`));
        expect(found).toEqual([]);
    });

    it('keeps no exception that excuses nothing', () => {
        const every = [...SOURCES].flatMap(([file, source]) => magicStringsIn(file, source));
        const idle = MAGIC_EXCEPTIONS.filter((exception) => !every.some((each) => excuses(exception, each)));
        expect(idle.map((exception) => exception.why), 'Remove these from MAGIC_EXCEPTIONS in tools/lint/engineTables.ts.').toEqual([]);
    });

    it('reports a name compared as a string', () => {
        expect(unexcusedMagicIn('client/shell/GameShell.ts', "if (mode === 'still') stop();").map((each) => each.value)).toEqual(['still']);
        expect(unexcusedMagicIn('client/shell/GameShell.test.ts', "if (mode === 'still') stop();")).toEqual([]);
    });
});
