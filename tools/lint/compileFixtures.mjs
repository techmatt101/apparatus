// Runs every dialect fixture through both compilers: `node tools/lint/compileFixtures.mjs [filter]`. A file under
// fixtures/ok/ must pass tsc and asc; a file under fixtures/fails/ must fail the compiler its first line names (`// fails: asc` or
// `tsc`). The scanner's test (dialect.scan.test.ts) reads the same files, so this is what grounds its rules in the
// real compilers. The whole run takes about ten seconds.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const HERE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const ROOT = join(HERE, '..', '..', '..');
const TSC = join(ROOT, 'node_modules/.bin/tsc');
const TSC_FLAGS = ['--ignoreConfig', '--noEmit', '--strict', '--target', 'ES2022', '--lib', 'ES2022', '--module', 'esnext', '--moduleResolution', 'bundler',
    '--verbatimModuleSyntax', '--isolatedModules', '--skipLibCheck', '--types', ''];
const PRELUDE_TYPES = join(ROOT, 'dialect/dialect.d.ts');

const worker = new Worker(new URL('../asc/ascWorker.mjs', import.meta.url));
let nextId = 0;
function asc(file) {
    const id = nextId++;
    return new Promise((resolve) => {
        const heard = (message) => {
            if (message.id !== id) return;
            worker.off('message', heard);
            resolve(message.ok);
        };
        worker.on('message', heard);
        worker.postMessage({ id, argv: [file, '--baseDir', ROOT, '--noColors', '--noEmit'] });
    });
}

function tsc(file) {
    try {
        execFileSync(TSC, [...TSC_FLAGS, PRELUDE_TYPES, file], { cwd: ROOT, stdio: 'pipe' });
        return true;
    } catch {
        return false;
    }
}

const filter = process.argv[2] ?? '';
let failures = 0;
for (const group of ['ok', 'fails']) {
    for (const name of readdirSync(join(HERE, group)).filter((n) => n.endsWith('.ts') && n.includes(filter)).sort()) {
        const file = relative(ROOT, join(HERE, group, name));
        const header = readFileSync(join(ROOT, file), 'utf8').split('\n')[0];
        const ascOk = await asc(file);
        const tscOk = tsc(file);
        const expected = group === 'ok' ? tscOk && ascOk
            : (header.includes('fails: asc') || header.includes('fails: tsc'))
                && (!header.includes('fails: asc') || !ascOk) && (!header.includes('fails: tsc') || !tscOk);
        if (!expected) {
            failures++;
            console.log(`${group}/${name}: tsc ${tscOk ? 'ok' : 'fails'}, asc ${ascOk ? 'ok' : 'fails'}, not as its folder and header say (${header})`);
        }
    }
}
await worker.terminate();
console.log(failures === 0 ? 'every fixture compiles or fails as it says' : `${failures} fixture(s) did not behave as they say`);
process.exit(failures === 0 ? 0 : 1);
