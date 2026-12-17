// The engine's own rules for a 2D canvas and for magic strings, held by `apparatus/no-canvas-2d` and
// `apparatus/no-magic-strings` (architecturePlugin.ts) over every file of the engine but its tools, tests and test
// support. A game holds its own files with its own tables over the same scanners (canvas2d.scan.ts, magicStrings.scan.ts).
import { isTestCode, matches } from './architecture.scan.ts';
import { canvas2dTouchesIn } from './canvas2d.scan.ts';
import { findMagicStrings, type MagicKind, type MagicString } from './magicStrings.scan.ts';

/** A place a 2D canvas may be touched, and why. */
export interface Canvas2dPlace {
    /** Globs, from the engine's root. */
    readonly files : readonly string[];
    readonly why : string;
}

/**
 * Every picture a game draws is painted by its paint worker, and its page only describes pictures and draws them once
 * they are on the GPU. So in the engine only these touch a 2D canvas; anywhere else the linter reports each line that
 * does. A place that no longer holds a file touching one fails `engineTables.test.ts`, so the list only shrinks.
 */
export const CANVAS_2D_ALLOWED : readonly Canvas2dPlace[] = [
    {
        files: ['client/render/canvas2d.ts', 'client/render/canvasText.ts', 'client/render/TextPictures.ts', 'client/render/GlyphSet.ts',
            'client/render/spriteBase.ts', 'client/render/spriteCache.ts', 'client/paint/paintSheet.ts'],
        why: "The painting helpers the paint worker paints with: a 2D context and the pool's canvases, words and glyphs, a sprite's " +
            'base measured as it is painted, the sprite cache and the sheet a request is painted onto. The page imports some of them to ' +
            'describe pictures, never to paint.',
    },
    {
        files: ['client/render/gpu/readable.ts'],
        why: "Reading a GPU texture's pixels back into a canvas, for the dev pages and tests that compare pictures.",
    },
    {
        files: ['client/debug/DebugOverlay.ts'],
        why: "The debug view's readouts, on a canvas of their own over the game's.",
    },
    {
        files: ['client/devPages/**'],
        why: 'The dev pages: the draw gallery paints test pictures, the paint check paints on the page to compare with the worker.',
    },
];

/** Whether a file (its path from the engine's root) may touch a 2D canvas. */
export const mayTouchCanvas2d = (file : string) : boolean =>
    file.startsWith('tools/') || isTestCode(file) || CANVAS_2D_ALLOWED.some((place) => matches(place.files, file));

/** The lines of a file that touch a 2D canvas where none may be touched: what the linter reports. */
export function canvas2dProblemsIn(file : string, source : string) : { line : number; message : string }[] {
    if (mayTouchCanvas2d(file)) return [];
    return canvas2dTouchesIn(source).map(({ line, what }) => ({
        line,
        message: `A 2D canvas is touched here (${what}). The engine paints pictures only where the paint worker paints them; ` +
            'only where it truly cannot move, add the file to CANVAS_2D_ALLOWED in tools/lint/engineTables.ts, saying why.',
    }));
}

/** A deliberate exception to no magic strings: what it covers, and why it isn't a name. */
export interface MagicException {
    readonly why : string;
    readonly kinds : readonly MagicKind[];
    /** Globs, from the engine's root. */
    readonly files : readonly string[];
    /** The values it covers (an exact value, or a pattern); every value if left out. */
    readonly values? : readonly (string | RegExp)[];
    /** What it must be used with (`MagicString.against`); anything if left out. */
    readonly against? : RegExp;
}

/**
 * A name the engine compares, switches on, looks up by or passes is an enum member. What the scan finds
 * (magicStrings.scan.ts) must be one of these, which say why; an exception that no longer excuses anything fails
 * `engineTables.test.ts`, so the list only shrinks.
 */
export const MAGIC_EXCEPTIONS : readonly MagicException[] = [
    {
        why: 'Asking what type a value has at run time: `typeof x === \'string\'`.',
        kinds: ['compared'],
        files: ['**'],
        against: /^typeof\b/,
    },
    {
        why: 'Text handling: an empty string, or a space when wrapping words.',
        kinds: ['compared'],
        files: ['**'],
        values: ['', ' '],
    },
    {
        why: "The browser's own names, which its types check: an AudioContext's state, a 2D context's text alignment and " +
            'baseline, a shader compilation message\'s type.',
        kinds: ['compared'],
        files: ['client/audio/AudioMixer.ts', 'client/render/canvasText.ts', 'client/render/gpu/GpuExecutor.ts'],
        values: ['running', 'closed', 'center', 'right', 'end', 'middle', 'top', 'error'],
    },
];

/** A magic string found in a file (its path from the engine's root). */
export interface FoundMagic extends MagicString {
    readonly file : string;
}

/** Whether an exception covers what was found. */
export function excuses(exception : MagicException, found : FoundMagic) : boolean {
    if (!exception.kinds.includes(found.kind) || !matches(exception.files, found.file)) return false;
    if (exception.against !== undefined && !exception.against.test(found.against)) return false;
    if (exception.values === undefined) return true;
    return exception.values.some((value) => typeof value === 'string' ? value === found.value : value.test(found.value));
}

/** Every magic string in a file, excused or not: none in the tools, tests or test support. */
export const magicStringsIn = (file : string, source : string) : FoundMagic[] =>
    file.startsWith('tools/') || isTestCode(file) ? [] : findMagicStrings(source).map((found) => ({ ...found, file }));

/** The magic strings in a file no exception excuses: what the linter reports. */
export const unexcusedMagicIn = (file : string, source : string) : FoundMagic[] =>
    magicStringsIn(file, source).filter((each) => !MAGIC_EXCEPTIONS.some((exception) => excuses(exception, each)));
