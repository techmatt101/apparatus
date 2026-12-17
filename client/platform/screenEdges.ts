/** Room kept clear round each edge of the screen, in UI pixels. */
export interface SafeArea {
    top : number;
    right : number;
    bottom : number;
    left : number;
}

export enum Side {
    LEFT = 'left',
    RIGHT = 'right',
}

/**
 * Where the UI can go round the screen's edges. The browser only gives one inset a side, as if a
 * notch ran the whole length of it, but an iPhone on its side has its notch (or Dynamic Island)
 * only in the middle of one side: the corners beside it are free, and so is the other side, apart
 * from its rounded corners.
 */
export interface ScreenEdges {
    /** For anything that runs along a whole edge, or could sit anywhere on it. */
    readonly safe : SafeArea;
    /** The room something on this side needs, running from `top` to `bottom` (UI pixels from the top of the screen). */
    side(side : Side, top : number, bottom : number) : number;
    /** Where down the sides a notch may be (UI pixels from the top of the screen), outside which `side` needs only a corner's room: null where an edge needs its room all along it. */
    readonly notch : { readonly top : number; readonly bottom : number } | null;
}

/** The screen as the browser reports it, in CSS pixels. */
export interface ScreenShape {
    width : number;
    height : number;
    /** The browser's own safe-area insets. */
    insets : SafeArea;
    /** Which side the notch is on, if it's known (from the way the phone is turned). */
    cutoutSide : Side | null;
    isIOS : boolean;
}

/** An inset this big or more is a Dynamic Island, which is shorter than a notch. */
const ISLAND_INSET = 59;
/** How far a Dynamic Island reaches either way from the middle of its side, in CSS pixels, with a little to spare. */
const ISLAND_REACH = 75;
/** ...and a notch, the longest any iPhone has had, with a little to spare. */
const NOTCH_REACH = 115;
/** The room a rounded corner needs, on top of the gap the UI keeps from the edges anyway. */
const CORNER_ROOM = 8;

/** Edges with the browser's insets all the way along. */
function plainEdges(safe : SafeArea) : ScreenEdges {
    return { safe, side: (side) => safe[side], notch: null };
}

/** Where the UI can go on a screen this shape, with the UI drawn `scale` CSS pixels to its own. */
export function screenEdgesFor(shape : ScreenShape, scale : number) : ScreenEdges {
    const { insets, width, height } = shape;
    const inUi = (px : number) => px / scale;
    const safe = { top: inUi(insets.top), right: inUi(insets.right), bottom: inUi(insets.bottom), left: inUi(insets.left) };
    // Only an iPhone on its side has its notch in the middle of a side, giving the same inset both sides.
    const isPhoneOnItsSide = shape.isIOS && width > height && insets.top === 0 && insets.left > 0 && insets.left === insets.right;
    if (!isPhoneOnItsSide) return plainEdges(safe);

    const notched = (side : Side) => shape.cutoutSide === null || shape.cutoutSide === side;
    const corner = Math.min(inUi(CORNER_ROOM), safe.left);
    const reach = insets.left >= ISLAND_INSET ? ISLAND_REACH : NOTCH_REACH;
    const notchTop = inUi(height / 2 - reach), notchBottom = inUi(height / 2 + reach);
    return {
        safe: { ...safe, left: notched(Side.LEFT) ? safe.left : corner, right: notched(Side.RIGHT) ? safe.right : corner },
        side: (side, top, bottom) => notched(side) && bottom > notchTop && top < notchBottom ? safe[side] : corner,
        notch: { top: notchTop, bottom: notchBottom },
    };
}

/**
 * Which side the notch is on, from the way the phone is turned: the top of the phone to the left
 * (turned anticlockwise, 90) or to the right (-90 or 270). Null held upright or when it can't tell.
 */
export function cutoutSideNow() : Side | null {
    const legacy = (window as { orientation? : number }).orientation;
    const angle = typeof legacy === 'number' ? legacy : screen.orientation?.angle;
    if (angle === 90) return Side.LEFT;
    if (angle === -90 || angle === 270) return Side.RIGHT;
    return null;
}
