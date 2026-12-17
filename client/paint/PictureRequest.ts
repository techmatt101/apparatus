/**
 * What a picture is, as plain data: the art that makes it (`art`, a name the art registry knows) and what that art is
 * handed (`args`). Anything running the same art modules (a worker) can make the very same picture from it, where the
 * closure handed to `sprite()` could never be sent there.
 */

/** A value a request may carry: what JSON can say. A nested request is one too. */
export type PlainValue = number | string | boolean | null | readonly PlainValue[] | { readonly [field : string] : PlainValue };

/** A picture's identity: the named art and its arguments (see the top of this file). */
// A type, not an interface, so a request is itself a plain value (an argument of another request).
// eslint-disable-next-line typescript/consistent-type-definitions
export type PictureRequest = {
    readonly art : string;
    readonly args : readonly PlainValue[];
};

/** A picture an art function is handed in place of a texture: its key, and the request that makes it. */
// eslint-disable-next-line typescript/consistent-type-definitions
export type PictureSource = {
    readonly key : string;
    readonly request : PictureRequest;
};

export function pictureRequest(art : string, args : readonly PlainValue[]) : PictureRequest {
    return { art, args };
}

/** A request as text, the same for equal requests whatever order an object's fields were written in: for keys and equality. */
export function requestText(request : PictureRequest) : string {
    return plainText(request);
}

function plainText(value : PlainValue) : string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${(value as readonly PlainValue[]).map(plainText).join(',')}]`;
    const fields = value as { readonly [field : string] : PlainValue };
    return `{${Object.keys(fields).sort().map((field) => `${JSON.stringify(field)}:${plainText(fields[field])}`).join(',')}}`;
}
