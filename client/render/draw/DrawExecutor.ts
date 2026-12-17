import type { DataPicture } from './DataPicture';
import type { DrawList } from './DrawList';
import type { HeldPicture, HeldSource } from './HeldPicture';
import type { SheetPicture } from '../SheetPicture';
import type { PlaneSource } from '../Texture';

/**
 * What plays a frame's draw list into pixels: the GPU's executor (`../gpu/GpuExecutor.ts`), or a test's
 * that writes it down. The renderer builds the list and hands it to the one it was given.
 */
export interface DrawExecutor {
    /** Plays the list, `width` by `height` of the canvas's own pixels. */
    play(list : DrawList, width : number, height : number) : void;
    /**
     * Forgets every copy kept of a picture (the GPU's atlas): every sprite was painted afresh (at a new
     * resolution), so none is worth keeping. Nothing to do for an executor that keeps none.
     */
    forgetPictures() : void;
    /**
     * Takes a finished picture to keep on its side, drawn from then on by what it gives back, until `letGo`. Its
     * pixels may be read after this returns (a GPU's copy is done on its queue's time): `free` is called once they
     * have been, and until then the picture is neither painted on nor reused. The executor says when; what freeing
     * means (back to the pool) is the caller's. `plane`, if given, is its companion plane (`Texture.plane`: a floor's normals),
     * kept beside it for a look that reads one.
     */
    hold(picture : HeldSource, free : () => void, plane? : PlaneSource | null) : HeldPicture;
    /** Lets go of what's kept for a held picture or a data picture that won't be drawn again. */
    letGo(picture : HeldPicture | DataPicture) : void;
    /**
     * Takes the pictures of a painted sheet (`paintSheet`), each kept by its key and drawn from then on wherever a
     * described texture of that key is drawn, until it's lost (`onPicturesLost`). `done` is called once the sheet's
     * pixels have been read, and the sheet may then be let go.
     */
    takeSheet(sheet : HeldSource, pictures : readonly SheetPicture[], done : () => void, planes? : HeldSource | null) : void;
    /** Told the keys of pictures taken from sheets that it no longer has (a page of its atlas emptied, a lost device): they're asked for again when next drawn. */
    onPicturesLost : ((keys : readonly string[]) => void) | null;
}
