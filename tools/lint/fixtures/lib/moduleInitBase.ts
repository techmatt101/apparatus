// The module ok/moduleInit.ts imports: it logs when its table is built.
let log : string = '';
let built : i32 = 0;

function buildBase() : f64[] {
    log += 'base;';
    built++;
    const out : f64[] = [];
    for (let i = 0; i < 4; i++) out.push(f64(i) + 0.5);
    return out;
}

export const BASE_TABLE : f64[] = buildBase();

export function baseCount() : i32 {
    log += 'count;';
    return built;
}

export function readLog() : string {
    return log;
}
