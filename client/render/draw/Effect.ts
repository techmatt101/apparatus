/**
 * What a `backdrop` command does to the frame drawn so far. Each splits the frame into two passes (one
 * to draw what's under it, one to read it back through the effect), so only a frame that asks pays.
 * What its four numbers and colour mean is the effect's own.
 */
export enum Effect {
    /** Drained of colour toward a tint: the numbers are how far (0 to 1); the colour is the tint. */
    GREY,
    /**
     * Torn: the frame so far kept as it is, for its halves to be drawn back from it after (`DrawList.tornHalf`, each on its side of
     * the tear and moved its own way, in any order with what goes between), and filled with the colour meanwhile, which shows in
     * the gap: what's drawn after it and before the halves is under them. No numbers.
     */
    TEAR,
    /**
     * Seen twice: the frame so far with a copy of itself over it, moved (P0, P1: in its units, taken to whole pixels) and faded
     * (P2, the copy's alpha). Where the copy would come from off the frame, the frame as it was.
     */
    DOUBLE,
}
