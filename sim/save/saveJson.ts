// The host's side of saving, as JavaScript: never compiled by asc. A saved value to the text the device
// keeps (JSON) and back (`saveText`, `saveOfText`), through the plain data `JSON.stringify` writes (`valueData`,
// `savedValue`, and `writtenData` for a SaveWriter's tokens, which tests read saves as).
import { SaveKind, SaveToken, SaveValue, SaveWriter } from './SaveWriter';

/** What the writer wrote, as plain data: the same bytes from `JSON.stringify` as the data it was written from. */
export function writtenData(writer : SaveWriter) : unknown {
    const out = writer.out;
    let at : i32 = 0;
    function read() : unknown {
        const token = out.tokens[at];
        const value = out.numbers[at];
        at++;
        if (token === SaveToken.OBJECT) {
            const object : Record<string, unknown> = {};
            while (out.tokens[at] !== SaveToken.END_OBJECT) {
                const key = out.strings[out.numbers[at]];
                at++;
                object[key] = read();
            }
            at++;
            return object;
        }
        if (token === SaveToken.ARRAY) {
            const array : unknown[] = [];
            while (out.tokens[at] !== SaveToken.END_ARRAY) array.push(read());
            at++;
            return array;
        }
        if (token === SaveToken.NUMBER) return value;
        if (token === SaveToken.STRING) return out.strings[value];
        if (token === SaveToken.TRUE) return true;
        if (token === SaveToken.FALSE) return false;
        return null;
    }
    return read();
}

/** A saved value as plain data: the same bytes from `JSON.stringify` as the data it was written from. */
export function valueData(value : SaveValue) : unknown {
    switch (value.kind) {
        case SaveKind.OBJECT: {
            const object : Record<string, unknown> = {};
            for (let i = 0; i < value.keys.length; i++) object[value.keys[i]] = valueData(value.items[i]);
            return object;
        }
        case SaveKind.ARRAY: return value.items.map(valueData);
        case SaveKind.NUMBER: return value.number;
        case SaveKind.STRING: return value.text;
        case SaveKind.BOOL: return value.flag;
        default: return null;
    }
}

/** A saved value as the text the device keeps: JSON. */
export function saveText(value : SaveValue) : string {
    return JSON.stringify(valueData(value));
}

/** A saved value back from the text the device keeps, or null if it isn't JSON. */
export function saveOfText(text : string) : SaveValue | null {
    try {
        return savedValue(JSON.parse(text));
    } catch {
        return null;
    }
}

/** Plain data from a saved game (parsed JSON) as a SaveValue, to `restore` from. Anything else reads as null. */
export function savedValue(data : unknown) : SaveValue {
    if (Array.isArray(data)) {
        const array = new SaveValue(SaveKind.ARRAY);
        for (let i = 0; i < data.length; i++) array.items.push(savedValue(data[i]));
        return array;
    }
    if (typeof data === 'number') {
        const number = new SaveValue(SaveKind.NUMBER);
        number.number = data;
        return number;
    }
    if (typeof data === 'string') {
        const text = new SaveValue(SaveKind.STRING);
        text.text = data;
        return text;
    }
    if (typeof data === 'boolean') {
        const flag = new SaveValue(SaveKind.BOOL);
        flag.flag = data;
        return flag;
    }
    if (data !== null && typeof data === 'object') {
        const object = new SaveValue(SaveKind.OBJECT);
        const fields = data as Record<string, unknown>;
        const keys = Object.keys(fields);
        for (let i = 0; i < keys.length; i++) {
            // Left out, as JSON leaves it out.
            if (fields[keys[i]] === undefined) continue;
            object.keys.push(keys[i]);
            object.items.push(savedValue(fields[keys[i]]));
        }
        return object;
    }
    return new SaveValue(SaveKind.NULL);
}
