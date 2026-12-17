import type { FrameCore } from '../../contract/frame/FrameCore';
import type { DrawList, Picture } from '../../client/render/draw/DrawList';
import { Space } from '../../client/render/draw/Space';
import type { WorldDrawing } from '../../client/render/Renderer';
import { BodyFrame, NUMBERS_PER_BODY } from '../contract/BodyFrame';

/** The look a sprite is drawn by when none is given: the executor's own. */
const PLAIN_LOOK = 0;

/**
 * Draws a bench's bodies (a `BodyFrame` its sim writes) as one picture each, `width` by `height` world units round the
 * middle of its box, in the order they were added, in the world as the frame's camera sees it. `picture` is asked for
 * the picture every frame; nothing is drawn while it has none.
 */
export class BodyDrawing implements WorldDrawing<FrameCore> {
    readonly #bodies : BodyFrame;
    readonly #picture : () => Picture | null;
    readonly #width : number;
    readonly #height : number;
    readonly #look : number;

    constructor(bodies : BodyFrame, picture : () => Picture | null, width : number, height : number, look = PLAIN_LOOK) {
        this.#bodies = bodies;
        this.#picture = picture;
        this.#width = width;
        this.#height = height;
        this.#look = look;
    }

    draw(list : DrawList, _textures : unknown, frame : FrameCore) {
        const picture = this.#picture();
        if (picture === null) return;
        const camera = frame.camera, zoom = camera.zoom;
        list.space(Space.WORLD, zoom, 0, 0, zoom, -camera.left * zoom, -camera.top * zoom);
        const bodies = this.#bodies, numbers = bodies.numbers;
        const width = this.#width, height = this.#height, look = this.#look;
        for (let i = 0; i < bodies.count; i++) {
            const x = numbers[i * NUMBERS_PER_BODY], y = numbers[i * NUMBERS_PER_BODY + 1];
            const sprite = list.sprite(picture, x - width / 2, y - height / 2, width, height);
            if (look !== PLAIN_LOOK) sprite.look(look);
        }
    }
}
