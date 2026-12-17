/**
 * The shapes a `shape` command draws, each worked out by distance in a fragment shader on the GPU, so
 * crisp at any size with no picture behind it. What each one's eight numbers are is in `ShapeAt`
 * (`DrawRecord.ts`); `DrawList` has a method per shape that fills them in.
 */
export enum Shape {
    /** A filled circle. */
    DISC,
    /** A filled ellipse, turned. */
    ELLIPSE,
    /** A circle's outline, solid or dashed. */
    RING,
    /** A share of a circle's outline, from an angle round. */
    ARC,
    /** A slice of a disc: a direction and how far either side of it. */
    WEDGE,
    /** A rounded bar filled a share of the way along, over a back colour: a gauge. */
    BAR,
    /** A thick line between two points with round ends. */
    CAPSULE,
    /** A soft round glow: up to three colours from its middle out. */
    GLOW,
    /** A plain filled rectangle. */
    RECT,
}
