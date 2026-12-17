// Which lines of a TypeScript file touch a 2D canvas, read from the source text: a game's lint rule (its own table of
// the places a 2D canvas may be touched) reports those that are anywhere else. Imports only the import scanner's masking.
import { maskSource } from './architecture.scan.ts';

/** A line that touches a 2D canvas, and what gives it away. */
export interface Canvas2dTouch {
    /** 1-based. */
    readonly line : number;
    readonly what : string;
}

/** What gives code away as painting on a 2D canvas, but for `getContext('2d')`, which needs its string read. */
const SIGNS : readonly { readonly pattern : RegExp; readonly what : string }[] = [
    { pattern: /\b(?:Offscreen)?CanvasRenderingContext2D\b/g, what: 'a 2D context\'s type' },
    { pattern: /\bPath2D\b/g, what: 'Path2D' },
    { pattern: /\bcontext2d\s*\(/g, what: "context2d(), a canvas's 2D context" },
    {
        pattern: /\.\s*(?:beginPath|fillRect|strokeRect|clearRect|fillText|strokeText|drawImage|createLinearGradient|createRadialGradient|createPattern|getImageData|putImageData|quadraticCurveTo|bezierCurveTo)\s*\(/g,
        what: 'a 2D context\'s drawing call',
    },
    { pattern: /\.\s*(?:fillStyle|strokeStyle|globalCompositeOperation)\s*=(?!=)/g, what: 'a 2D context\'s paint setting' },
];

/** Every line of a file's source that touches a 2D canvas (comments and the insides of strings aside), in order. */
export function canvas2dTouchesIn(source : string) : Canvas2dTouch[] {
    const { code, strings } = maskSource(source);
    const lineStarts = [0];
    for (let k = 0; k < code.length; k++) if (code.charCodeAt(k) === 10) lineStarts.push(k + 1);
    const lineAt = (offset : number) => {
        let line = 0;
        while (line + 1 < lineStarts.length && lineStarts[line + 1] <= offset) line++;
        return line + 1;
    };
    const found : Canvas2dTouch[] = [];
    for (const match of code.matchAll(/\bgetContext\s*\(\s*/g)) {
        const quote = match.index + match[0].length;
        if (strings.get(quote) === '2d') found.push({ line: lineAt(match.index), what: "getContext('2d')" });
    }
    for (const { pattern, what } of SIGNS) {
        for (const match of code.matchAll(pattern)) found.push({ line: lineAt(match.index), what });
    }
    // One finding a line: the first thing that gives it away.
    const byLine = new Map<number, Canvas2dTouch>();
    for (const each of found) if (!byLine.has(each.line)) byLine.set(each.line, each);
    return [...byLine.values()].sort((a, b) => a.line - b.line);
}
