/**
 * The engine's files in its dialect folders that are TypeScript by nature: the host's side, which asc never compiles
 * (check-asc leaves them out) and the dialect's lint rules do not read. Each with why. Keep it tiny.
 */
export const ENGINE_HOST_ONLY : ReadonlyMap<string, string> = new Map([
    ['sim/save/saveJson.ts', 'The bridge between a SaveWriter\'s tokens and the JSON the host stores: asc has no JSON, typeof or Object.keys, and the host (JavaScript) does this side of saving. Tests read saves as its plain data.'],
]);
