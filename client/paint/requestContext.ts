import type { PictureRequest, PlainValue } from './PictureRequest';

/**
 * The request being answered now: set round the call that makes a picture (by the sprite book, an `ArtSprite`, a named
 * art function, `runRequest`), so `sprite()` can record what made each picture. Requests nest, the innermost answering;
 * each is taken off again as its call ends, also when it throws.
 *
 * Kept as a stack of names and arguments, and a request object made only when one is asked for (a picture made for the
 * first time), so a named art function called every frame makes nothing but its arguments.
 */
const arts : string[] = [];
const argsOf : (readonly PlainValue[])[] = [];
const requests : (PictureRequest | null)[] = [];

/** The request being answered now, or null when none is. */
export function currentRequest() : PictureRequest | null {
    const top = arts.length - 1;
    return top < 0 ? null : requestAt(top);
}

/** How many requests are being answered, one inside another. */
export function requestDepth() : number {
    return arts.length;
}

/** The request being answered at a depth (0 the outermost), made as a request object if it wasn't one yet. */
export function requestAt(depth : number) : PictureRequest {
    let request = requests[depth];
    if (request === null) request = requests[depth] = { art: arts[depth], args: argsOf[depth] };
    return request;
}

/** Answers `request` while `make` runs: whatever it makes is that request's. */
export function withRequest<T>(request : PictureRequest, make : () => T) : T {
    enterRequest(request.art, request.args, request);
    try {
        return make();
    } finally {
        leaveRequest();
    }
}

/** Starts answering the request of `art` with `args` (`leaveRequest` ends it): for a caller that would rather make no closure. */
export function enterRequest(art : string, args : readonly PlainValue[], request : PictureRequest | null = null) {
    arts.push(art);
    argsOf.push(args);
    requests.push(request);
}

/** Ends the request `enterRequest` began last. */
export function leaveRequest() {
    arts.pop();
    argsOf.pop();
    requests.pop();
}
