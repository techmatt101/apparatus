// Compiles AssemblyScript files with the real compiler (asc 0.28), each named file whole: every class and method in
// it, not just what is reached (ascWorker.mjs). What they import is compiled as far as they use it.
//
//   node tools/asc/checkAsc.ts                 the engine: every dialect file of it (contract/, sim/, and each module's
//                                              contract/ and sim/): `asc ok (...)` or what broke
//   node tools/asc/checkAsc.ts sim/core       those files or folders: their errors by line, then a count per file for
//                                              the errors in what they import
//
// A game runs the same check over its own files only (`checkAsc({ root, base, folders, hostOnly, label })`), reaching
// the engine through its `apparatus/...` imports: an engine file named as an entry too would be compiled twice.
// A folder means every .ts file in it, less tests, test support (`testing/`), declaration files and the host-only
// files (hostOnly: the host's side, TypeScript by nature, with why). With `--use Math=JSMath`, the browser's own Math.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAsc, ENGINE_ROOT } from './wasm.ts';
import { ENGINE_HOST_ONLY } from './hostOnly.ts';

const ERRORS_SHOWN = 10;
const IMPORTS_SHOWN = 8;
const LINE_WIDTH = 180;

/** Every .ts file under a path (relative to the root), less tests, test support, declarations and the host-only files. */
function sourcesUnder(path : string, root : string, isHostOnly : (path : string) => boolean) : string[] {
    const full = join(root, path);
    if (statSync(full).isFile()) return isHostOnly(path) ? [] : [path];
    const found : string[] = [];
    for (const name of readdirSync(full).sort()) {
        const child = `${path}/${name}`;
        if (statSync(join(root, child)).isDirectory()) {
            if (name !== 'testing' && name !== 'node_modules') found.push(...sourcesUnder(child, root, isHostOnly));
        } else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts') && !isHostOnly(child)) {
            found.push(child);
        }
    }
    return found;
}

function compile(entries : readonly string[], root : string) : Promise<{ ok : boolean; errors : string }> {
    return runAsc([...entries, '--baseDir', root, '--noColors', '--noEmit', '--use', 'Math=JSMath']);
}

/** asc's report as one record per error: where (`file:line`, or `?`), the file, and the message with its code. */
interface AscError {
    readonly file : string;
    readonly where : string;
    readonly message : string;
}

function errorsIn(report : string, base : string) : AscError[] {
    const lines = report.split('\n');
    const errors : AscError[] = [];
    for (let i = 0; i < lines.length; i++) {
        const head = /^ERROR (\S+): (.*)$/.exec(lines[i]);
        if (head === null) continue;
        let file = '?';
        let where = '?';
        for (let j = i + 1; j < lines.length && !/^(ERROR|WARNING|FAILURE) /.test(lines[j]); j++) {
            const at = /in (\S+?)\((\d+),\d+\)/.exec(lines[j]);
            if (at !== null) {
                file = at[1];
                where = `${shown(at[1], base)}:${at[2]}`;
                break;
            }
        }
        errors.push({ file, where, message: `${head[1]} ${head[2]}` });
    }
    return errors;
}

function countsByFile(errors : readonly AscError[]) : [string, number][] {
    const counts = new Map<string, number>();
    for (const { file } of errors) counts.set(file, (counts.get(file) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

function shown(file : string, base : string) : string {
    return base === '' ? file : file.replace(`${base}/`, '');
}

/** What to check: the root, the folder under it the paths are given from (`''` for the root), the folders compiled by default, and the files left out. */
export interface CheckOptions {
    readonly root : string;
    readonly base : string;
    readonly folders : readonly string[];
    readonly hostOnly : ReadonlyMap<string, string>;
    /** What the default folders are called in the report (`sim and contract`). */
    readonly label : string;
    /** The command line's arguments: paths (under `base`, or the root) to check instead of the default folders. */
    readonly args : readonly string[];
}

/** Checks, prints the report, and gives the exit code (0 ok, 1 errors, 2 nothing to check). */
export async function checkAsc({ root, base, folders, hostOnly, label, args } : CheckOptions) : Promise<number> {
    const named = args.filter((arg) => !arg.startsWith('--'));
    const fromRoot = (path : string) : string | null => {
        const trimmed = path.replace(/\/$/, '');
        if (existsSync(join(root, base, trimmed))) return base === '' ? trimmed : `${base}/${trimmed}`;
        if (existsSync(join(root, trimmed))) return relative(root, join(root, trimmed));
        return null;
    };
    const isHostOnly = (path : string) : boolean => hostOnly.has(base === '' ? path : relative(base, path));
    const missing = named.filter((path) => fromRoot(path) === null);
    if (missing.length > 0) {
        console.log(`no such path: ${missing.join(', ')}`);
        return 2;
    }
    const whole = named.length === 0;
    const paths = whole ? folders.map((path) => (base === '' ? path : `${base}/${path}`)) : named.map((path) => fromRoot(path)!);
    const entries = [...new Set(paths.flatMap((path) => sourcesUnder(path, root, isHostOnly)))];
    if (entries.length === 0) {
        console.log('asc: no files to compile');
        return 2;
    }

    const started = Date.now();
    const { ok, errors: report } = await compile(entries, root);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const errors = errorsIn(report, base);
    const entrySet = new Set(entries);
    const own = errors.filter((error) => entrySet.has(error.file));
    const imported = errors.filter((error) => !entrySet.has(error.file));

    if (ok) {
        console.log(`asc ok (${entries.length} files${whole ? ` of ${label}` : ''}, ${seconds}s)`);
        return 0;
    }

    const what = whole ? label : `the ${entries.length} file(s) named`;
    console.log(`asc: ${own.length} error(s) in ${what}, ${imported.length} in files they import (${seconds}s)`);
    if (errors.length === 0) console.log(`  ${report.trim().split('\n').slice(-4).join('\n  ')}`);
    for (const { where, message } of own.slice(0, ERRORS_SHOWN)) console.log(`  ${where}  ${message}`.slice(0, LINE_WIDTH));
    const rest = own.slice(ERRORS_SHOWN);
    if (rest.length > 0) {
        console.log(`  and ${rest.length} more:`);
        for (const [file, count] of countsByFile(rest)) console.log(`    ${String(count).padStart(4)}  ${shown(file, base)}`);
    }
    if (imported.length > 0) {
        const files = countsByFile(imported);
        console.log(`  in the ${files.length} file(s) they import that don't compile, most first:`);
        for (const [file, count] of files.slice(0, IMPORTS_SHOWN)) console.log(`    ${String(count).padStart(4)}  ${shown(file, base)}`);
        if (files.length > IMPORTS_SHOWN) console.log(`    and ${files.length - IMPORTS_SHOWN} more`);
    }
    return 1;
}

/** The engine's dialect folders: contract/ and sim/, and each module's own. */
export function engineFolders() : string[] {
    const found = ['contract', 'sim'];
    for (const name of readdirSync(ENGINE_ROOT).sort()) {
        if (['contract', 'sim', 'dialect', 'runtime', 'client', 'tools', 'node_modules', 'bench'].includes(name) || name.startsWith('.')) continue;
        for (const half of ['contract', 'sim']) {
            if (existsSync(join(ENGINE_ROOT, name, half))) found.push(`${name}/${half}`);
        }
    }
    return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.exit(await checkAsc({ root: ENGINE_ROOT, base: '', folders: engineFolders(), hostOnly: ENGINE_HOST_ONLY, label: 'the engine', args: process.argv.slice(2) }));
}
