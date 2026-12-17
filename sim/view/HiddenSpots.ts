/**
 * Where nothing standing is shown at all, shadow and all (somewhere still shut away): what the frame
 * leaves out as it's built. A world with nowhere hidden hands the frame none.
 */
export abstract class HiddenSpots {
    abstract isHiddenAt(x : number, y : number) : boolean;
}
