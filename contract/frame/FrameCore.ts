import { CameraPose } from './CameraPose';
import { LoadedChunks } from './LoadedChunks';
import { SpriteList } from './SpriteList';

/**
 * What every game's frame holds for the engine to draw: the game time it covers, whether the game is stopped, where
 * the camera is, the chunks loaded and what stands and lies in the world, as plain records (see FrameCoreBuilder in
 * `sim/engine/view/`). A game's frame extends it with its own records. It never crosses the WebAssembly module's
 * edge whole: a host reads it part by part.
 */
export class FrameCore {
    /** The game time this frame covers (tenths of a second): 0 for a repaint with no step behind it. */
    dt : number = 0;
    /** Whether the game is stopped (the title, the pause menu, a dialog): the world still animates. */
    isPaused : boolean = false;
    camera : CameraPose = new CameraPose();
    /** The chunks loaded, in the order their pictures are drawn. */
    chunks : LoadedChunks = new LoadedChunks();
    /** What stands and lies in the world, in the order it's drawn. */
    sprites : SpriteList = new SpriteList();
}
