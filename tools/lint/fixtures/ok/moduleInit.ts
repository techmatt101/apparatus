// Module-level tables built by calling functions at load, across modules: asc runs each module's
// top-level code in import order (as ES modules do), lazily per global only where it can.
import { BASE_TABLE, baseCount, readLog } from '../lib/moduleInitBase';

function build() : f64[] {
    const out : f64[] = [];
    for (let i = 0; i < BASE_TABLE.length; i++) out.push(BASE_TABLE[i] * 10);
    return out;
}

export const DERIVED : f64[] = build();
const COUNT_AT_LOAD : i32 = baseCount();

export function derivedTable() : f64 {
    return DERIVED[2] + f64(COUNT_AT_LOAD) * 1000;
}

export function initOrder() : string {
    return readLog();
}
