// What a feature saves itself through (`save(writer)`) and restores from (`restore(value)`). The writer
// records a flat stream of tokens (numbers stay f64 bits, strings go in a table); the host turns that into
// JSON (saveJson.ts), so the bytes are exactly what `JSON.stringify` of the same plain data gives. asc never
// prints a number into a save: it prints 3 as "3.0".

export enum SaveToken {
    OBJECT,
    END_OBJECT,
    ARRAY,
    END_ARRAY,
    /** `numbers` holds the key's index in `strings`. */
    KEY,
    NUMBER,
    /** `numbers` holds the string's index in `strings`. */
    STRING,
    TRUE,
    FALSE,
    NULL,
}

/** The written stream: plain data, so asc's bindings copy it out to the host as a plain object. */
export class SaveTokens {
    tokens : i32[] = [];
    /** One per token: the number, or the index of the key or string in `strings`, or 0. */
    numbers : f64[] = [];
    strings : string[] = [];
}

export class SaveWriter {
    readonly out : SaveTokens = new SaveTokens();

    beginObject() : SaveWriter {
        return this.push(SaveToken.OBJECT, 0);
    }

    endObject() : SaveWriter {
        return this.push(SaveToken.END_OBJECT, 0);
    }

    beginArray() : SaveWriter {
        return this.push(SaveToken.ARRAY, 0);
    }

    endArray() : SaveWriter {
        return this.push(SaveToken.END_ARRAY, 0);
    }

    key(name : string) : SaveWriter {
        return this.push(SaveToken.KEY, this.text(name));
    }

    number(value : f64) : SaveWriter {
        return this.push(SaveToken.NUMBER, value);
    }

    string(value : string) : SaveWriter {
        return this.push(SaveToken.STRING, this.text(value));
    }

    bool(value : bool) : SaveWriter {
        return this.push(value ? SaveToken.TRUE : SaveToken.FALSE, 0);
    }

    nothing() : SaveWriter {
        return this.push(SaveToken.NULL, 0);
    }

    /** A list of strings, as an array. */
    strings(values : string[]) : SaveWriter {
        this.beginArray();
        for (let i = 0; i < values.length; i++) this.string(values[i]);
        return this.endArray();
    }

    /** A list of yes-or-nos, as an array. */
    bools(values : bool[]) : SaveWriter {
        this.beginArray();
        for (let i = 0; i < values.length; i++) this.bool(values[i]);
        return this.endArray();
    }

    numberField(name : string, value : f64) : SaveWriter {
        return this.key(name).number(value);
    }

    stringField(name : string, value : string) : SaveWriter {
        return this.key(name).string(value);
    }

    boolField(name : string, value : bool) : SaveWriter {
        return this.key(name).bool(value);
    }

    private text(value : string) : f64 {
        this.out.strings.push(value);
        return f64(this.out.strings.length - 1);
    }

    private push(token : SaveToken, value : f64) : SaveWriter {
        this.out.tokens.push(token);
        this.out.numbers.push(value);
        return this;
    }
}

export enum SaveKind {
    OBJECT,
    ARRAY,
    NUMBER,
    STRING,
    BOOL,
    NULL,
}

/** A saved value, read back: what `restore` is given. Missing fields come back as null. */
export class SaveValue {
    readonly kind : SaveKind;
    number : f64 = 0;
    text : string = '';
    flag : bool = false;
    readonly keys : string[] = [];
    readonly items : SaveValue[] = [];

    constructor(kind : SaveKind) {
        this.kind = kind;
    }

    get isNull() : bool {
        return this.kind === SaveKind.NULL;
    }

    get length() : i32 {
        return this.items.length;
    }

    at(index : i32) : SaveValue {
        return this.items[index];
    }

    /** The field with this name, or null if the save has none. */
    field(name : string) : SaveValue | null {
        if (this.kind !== SaveKind.OBJECT) return null;
        for (let i = 0; i < this.keys.length; i++) if (this.keys[i] === name) return this.items[i];
        return null;
    }

    /** Gives the field with this name a new value where it stands, or adds it last if there's none: as `{ ...object, [name]: value }` would. */
    set(name : string, value : SaveValue) : void {
        for (let i = 0; i < this.keys.length; i++) {
            if (this.keys[i] !== name) continue;
            this.items[i] = value;
            return;
        }
        this.keys.push(name);
        this.items.push(value);
    }

    /** The field with this name, or a null value if the save has none: for a part that reads a null as nothing kept. */
    fieldOrNothing(name : string) : SaveValue {
        const found = this.field(name);
        return found !== null ? found : new SaveValue(SaveKind.NULL);
    }

    numberOr(name : string, fallback : f64) : f64 {
        const found = this.field(name);
        return found !== null && found.kind === SaveKind.NUMBER ? found.number : fallback;
    }

    stringOr(name : string, fallback : string) : string {
        const found = this.field(name);
        return found !== null && found.kind === SaveKind.STRING ? found.text : fallback;
    }

    boolOr(name : string, fallback : bool) : bool {
        const found = this.field(name);
        return found !== null && found.kind === SaveKind.BOOL ? found.flag : fallback;
    }

    /** The items of the array field with this name, or none if it isn't an array. */
    listOf(name : string) : SaveValue[] {
        const found = this.field(name);
        return found !== null && found.kind === SaveKind.ARRAY ? found.items : [];
    }

    /** The strings in the array field with this name (anything else in it reads as ''), or none if it isn't an array. */
    stringsOf(name : string) : string[] {
        const items = this.listOf(name);
        const strings : string[] = [];
        for (let i = 0; i < items.length; i++) strings.push(items[i].text);
        return strings;
    }

    /** The yes-or-nos in the array field with this name (anything else in it reads as no), or none if it isn't an array. */
    boolsOf(name : string) : bool[] {
        const items = this.listOf(name);
        const flags : bool[] = [];
        for (let i = 0; i < items.length; i++) flags.push(items[i].flag);
        return flags;
    }

    /** Whether the field with this name is of this kind (false if there's none). */
    has(name : string, kind : SaveKind) : bool {
        const found = this.field(name);
        return found !== null && found.kind === kind;
    }
}

/** Reads a token stream (from a SaveWriter, or from JSON on the host side) back into values. */
export class SaveReader {
    private at : i32 = 0;
    private readonly tokens : i32[];
    private readonly numbers : f64[];
    private readonly strings : string[];

    constructor(tokens : i32[], numbers : f64[], strings : string[]) {
        this.tokens = tokens;
        this.numbers = numbers;
        this.strings = strings;
    }

    static of(writer : SaveWriter) : SaveValue {
        return new SaveReader(writer.out.tokens, writer.out.numbers, writer.out.strings).read();
    }

    read() : SaveValue {
        const token = this.tokens[this.at];
        const value = this.numbers[this.at];
        this.at++;
        if (token === SaveToken.OBJECT) {
            const object = new SaveValue(SaveKind.OBJECT);
            while (this.tokens[this.at] !== SaveToken.END_OBJECT) {
                const key = this.strings[i32(this.numbers[this.at])];
                this.at++;
                object.keys.push(key);
                object.items.push(this.read());
            }
            this.at++;
            return object;
        }
        if (token === SaveToken.ARRAY) {
            const array = new SaveValue(SaveKind.ARRAY);
            while (this.tokens[this.at] !== SaveToken.END_ARRAY) array.items.push(this.read());
            this.at++;
            return array;
        }
        if (token === SaveToken.NUMBER) {
            const number = new SaveValue(SaveKind.NUMBER);
            number.number = value;
            return number;
        }
        if (token === SaveToken.STRING) {
            const text = new SaveValue(SaveKind.STRING);
            text.text = this.strings[i32(value)];
            return text;
        }
        if (token === SaveToken.TRUE || token === SaveToken.FALSE) {
            const flag = new SaveValue(SaveKind.BOOL);
            flag.flag = token === SaveToken.TRUE;
            return flag;
        }
        return new SaveValue(SaveKind.NULL);
    }
}
