/*
 * How a draw list keeps a command: a record of `STRIDE` numbers (doubles) in one typed array, the
 * same few first for every command (`At`), then the command's own from `At.FIRST` (one enum per
 * command below). Anything that isn't a number (a texture, a target, a data picture) goes in the
 * list's side table, and the record keeps its index there (`At.SIDE`, -1 for none). Points (a fan's
 * ray ends, a ribbon's line) are copied into the list's own points array, and the record keeps where
 * they start and how many there are. A colour is kept as four floats, straight red, green, blue and
 * alpha, each 0 to 1 (see `colour.ts`).
 */

/** What a command does. */
export enum Op {
    /** Where a space begins: everything after it is in it, until the next. */
    SPACE,
    /** Moves, turns and scales everything after it, until its `POP`, on top of what's pushed already. */
    PUSH,
    POP,
    SPRITE,
    /** A sprite stood up on its feet, by `standUpright`'s sums. */
    STOOD,
    SHAPE,
    FAN,
    RIBBON,
    /** The whole screen in one colour. */
    FILL,
    /** Begins drawing into a target, until `END_TARGET`. */
    TARGET,
    END_TARGET,
    BACKDROP,
    /** A band between two lines of points, filled. */
    STRIP,
    /** A picture (or the frame a tear kept) drawn only on one side of a line. */
    SIDE,
    /** Everything after it kept within a box, until `UNCLIP`. */
    CLIP,
    UNCLIP,
    /**
     * A step a module draws itself (`DrawList.custom`): its kind and payload, played by whatever the executor was extended
     * with for that kind, in its place in the frame (see `CustomPass`).
     */
    CUSTOM,
}

/** Where every command keeps its common fields. */
export enum At {
    OP,
    /** The `Space` it's in. */
    SPACE,
    /** Its matrix: an index into the list's matrices, 0 for none pushed. */
    MATRIX,
    /** How opaque it's drawn, 0 to 1 (a sprite's whole picture; multiplied into a shape's colours). */
    ALPHA,
    /** Its `Blend`. */
    BLEND,
    /** Its entry in the side table, or -1 for none. */
    SIDE,
    /** The first of the command's own. */
    FIRST,
}

/** SPACE (the matrix from its units to the canvas's own pixels; which space is the record's own `At.SPACE`) and PUSH (the matrix pushed on top), as a canvas's `transform(a, b, c, d, e, f)`. */
export enum MatrixAt { A = At.FIRST, B, C, D, E, F }

/**
 * SPRITE: its box (top left, width, height), turned and scaled about the box's middle; part of its picture (CROP_WIDTH < 0 for
 * all of it); a colour it's mixed toward by the tint's alpha; how grey; a mask it's greyed by (`SpriteEdit.greyBy`: its entry
 * in the side table, -1 for none) and the part of the mask laid over its box, as shares of the mask.
 */
export enum SpriteAt {
    X = At.FIRST, Y, WIDTH, HEIGHT, TURN, SCALE_X, SCALE_Y,
    CROP_X, CROP_Y, CROP_WIDTH, CROP_HEIGHT,
    TINT_RED, TINT_GREEN, TINT_BLUE, TINT_ALPHA,
    GREY,
    MASK, MASK_X, MASK_Y, MASK_WIDTH, MASK_HEIGHT,
    /** Which look draws it: 0 the executor's own, or one a module added (`GpuExecutor.addLook`). */
    LOOK,
}

/** STOOD: `standUpright`'s numbers (its feet at X on the foot line, turned by ANGLE about PIVOT above them, then scaled about them), a tint and how grey, as a sprite's. */
export enum StoodAt {
    X = At.FIRST, FOOT_LINE, ANGLE, PIVOT, SCALE_X, SCALE_Y,
    TINT_RED, TINT_GREEN, TINT_BLUE, TINT_ALPHA,
    GREY,
}

/**
 * SHAPE: which, its eight numbers and up to three colours. What the numbers are for each shape (as the
 * DrawList methods that make them have them):
 *
 * | Shape | P0 | P1 | P2 | P3 | P4 | P5 | P6 | P7 | Colours |
 * |---|---|---|---|---|---|---|---|---|---|
 * | DISC | x | y | radius | | | | | | fill |
 * | ELLIPSE | x | y | radius x | radius y | rotation | | | | fill |
 * | RING | x | y | radius | width | dash | gap | dash offset | | line |
 * | ARC | x | y | radius | width | start angle | share of the circle | dash | gap | line |
 * | WEDGE | x | y | radius | angle | half angle | | | | fill |
 * | BAR | x | y | width | height | corner radius | share filled | | | fill, back |
 * | CAPSULE | x1 | y1 | x2 | y2 | width | | | | line |
 * | GLOW | x | y | radius | stop 0 | stop 1 (-1 for none) | stop 2 | | | at each stop |
 * | RECT | x | y | width | height | turn (about its middle) | | | | fill |
 *
 * Three options keep their numbers in the slots no shape above uses: a disc or a wedge that fades
 * (`FADES` 1, its colour at the rim in `FADE_COLOUR`, the shape's own at its middle), a disc,
 * ellipse, bar or rect outlined (`OUTLINE_WIDTH` above 0, in `OUTLINE_COLOUR`, centred on its edge),
 * and an ellipse's outline dashed (`OUTLINE_DASH`, `OUTLINE_GAP`, `OUTLINE_DASH_OFFSET`: the first three
 * of the second colour's slots, which an ellipse has no use for; a dash of 0 is solid).
 */
export enum ShapeAt {
    KIND = At.FIRST, P0, P1, P2, P3, P4, P5, P6, P7,
    /** The first colour's four floats; the second and third follow at COLOUR_1 and COLOUR_2. */
    COLOUR_0, COLOUR_1 = COLOUR_0 + 4, COLOUR_2 = COLOUR_1 + 4,
    /** 1 when a disc or wedge fades from its colour at the middle to `FADE_COLOUR` at its rim. */
    FADES = P6,
    /** How wide a disc's, ellipse's, bar's or rect's outline is (0 for none). */
    OUTLINE_WIDTH = P7,
    /** The colour a disc or wedge fades to at its rim. */
    FADE_COLOUR = COLOUR_1,
    /** An outline's colour. */
    OUTLINE_COLOUR = COLOUR_2,
    /** An ellipse's outline dashed: how long each dash, the gap between and how far along the pattern starts (0, 0, 0 for solid). */
    OUTLINE_DASH = COLOUR_1,
    OUTLINE_GAP = COLOUR_1 + 1,
    OUTLINE_DASH_OFFSET = COLOUR_1 + 2,
}

/**
 * FAN: its middle, how far it reaches, its points (x, y pairs in the list's points from FROM, COUNT pairs), its colour at the
 * middle and at the reach. A fan of a picture (`DrawList.fanOf`) has the picture as its side entry, the box it's laid over
 * (LEFT, TOP, WIDTH, HEIGHT) and no reach or colours, and closes back to its first point.
 */
export enum FanAt { X = At.FIRST, Y, RANGE, FROM, COUNT, LEFT, TOP, WIDTH, HEIGHT, INNER = ShapeAt.COLOUR_0, OUTER = ShapeAt.COLOUR_1 }

/** RIBBON: its points (as a fan's), how wide, its colour. */
export enum RibbonAt { FROM = At.FIRST, COUNT, WIDTH, COLOUR = ShapeAt.COLOUR_0 }

/** STRIP: its points (as a fan's: COUNT pairs, a point on one edge then its partner on the other), its colour. */
export enum StripAt { FROM = At.FIRST, COUNT, COLOUR = ShapeAt.COLOUR_0 }

/**
 * SIDE: the line (its points as a fan's), the way to the side drawn (NX, NY, a unit vector), how far it's drawn out from the line
 * (REACH), how far the line and what's drawn are moved that way (SHIFT); for a picture (the side entry), the box it's laid over and its
 * part of the picture (as a sprite's crop: CROP_WIDTH < 0 for all of it); with no side entry, the frame the last tear kept.
 */
export enum SideAt {
    FROM = At.FIRST, COUNT, NX, NY, REACH, SHIFT,
    LEFT, TOP, WIDTH, HEIGHT,
    CROP_X, CROP_Y, CROP_WIDTH, CROP_HEIGHT,
}

/** CLIP: the box (left, top, width, height, in its units under its space and pushes). */
export enum ClipAt { LEFT = At.FIRST, TOP, WIDTH, HEIGHT }

/** CUSTOM: which kind of step (the payload is the side entry). */
export enum CustomAt { KIND = At.FIRST, LOG_LINE }

/** FILL: its colour. */
export enum FillAt { COLOUR = ShapeAt.COLOUR_0 }

/** TARGET: its size in its own pixels (the target itself is the side entry). */
export enum TargetAt { WIDTH = At.FIRST, HEIGHT }

/**
 * BACKDROP: which `Effect`, its four numbers, the box it's kept within (left, top, width, height in its units, under its space and
 * pushes: WIDTH below 0 for the whole frame) and its colour.
 */
export enum BackdropAt { EFFECT = At.FIRST, P0, P1, P2, P3, LEFT, TOP, WIDTH, HEIGHT, COLOUR = ShapeAt.COLOUR_0 }

/** How many numbers a record takes: enough for the longest (a shape's three colours, or a sprite's mask and look). */
export const STRIDE = Math.max(ShapeAt.COLOUR_2 + 4, SpriteAt.LOOK + 1);
