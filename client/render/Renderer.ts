import type { Canvas } from './Canvas';
import type { PaintedFrame, SpriteDraw, SpriteSource, ViewPose } from './PaintedFrame';
import type { ListedPicture } from './ListedPicture';
import type { Texture, TextureLookup } from './Texture';
import { PAINTED_HERE, type PictureGate } from './PictureGate';
import { Blend } from './draw/Blend';
import type { DrawExecutor } from './draw/DrawExecutor';
import { RendererLook } from './RendererLook';
import { DrawList, type SpriteEdit, type StoodEdit } from './draw/DrawList';
import { Space } from './draw/Space';
import { isInViewAround } from '../../contract/math/inView';

const BLUR_GHOST_ALPHA = 0.45;

/**
 * Something drawn in the world: it adds its commands to the frame's draw list, in world units. It's
 * handed the renderer's lookup for the pictures sprite references stand for, for drawing that shows what
 * something wears (a character's face held up, a sprite's size), and the frame being painted, which is
 * all it should draw from.
 */
export interface WorldDrawing<F = unknown> {
    draw(list : DrawList, textures : TextureLookup, frame : F) : void;
}

/** Something drawn on the screen, over the world: as WorldDrawing, in CSS pixels, with the screen's size. */
export interface ScreenDrawing<F = unknown> {
    draw(list : DrawList, width : number, height : number, textures : TextureLookup, frame : F) : void;
}

/** A drawing, the layer it's drawn at and when it was added (the order within a layer). */
interface Layered<D> {
    readonly layer : number;
    readonly order : number;
    readonly drawing : D;
}

/** Lowest layer first, and within a layer in the order added. */
function byLayer<D>(a : Layered<D>, b : Layered<D>) {
    return a.layer - b.layer || a.order - b.order;
}

/**
 * Paints a frame (anything with a camera pose and a list of sprites, as `PaintedFrame` says: the game's
 * is `contract/frame/Frame.ts`): builds the frame's draw list (the background, the world's drawings in
 * layer order, its own shadows, flat and standing sprites among them wherever they're put, then the
 * screen's over it) and has its executor (the GPU's) play it.
 */
export class Renderer<F extends PaintedFrame = PaintedFrame> {
    /** The frame's commands, kept from frame to frame. */
    readonly #list = new DrawList();
    readonly #executor : DrawExecutor;
    #canvas : Canvas;
    /** Turns what each sprite wears (a sprite reference) into the picture to draw. */
    readonly #textures : TextureLookup;
    /** What's drawn in the world, by layer. Never changed in place, so a paint under way keeps the list it began with. */
    #world : readonly Layered<WorldDrawing<F>>[] = [];
    /** What's drawn on the screen over the world, by layer. */
    #screen : readonly Layered<ScreenDrawing<F>>[] = [];
    #added = 0;
    #shake = 0;
    /** The world's matrix the last frame was painted under (the camera's, with the shake), as a canvas's transform keeps it. */
    readonly #worldMatrix = new Float64Array([1, 0, 0, 1, 0, 0]);

    /** The shadow under every sprite that has one. */
    readonly shadows : WorldDrawing<F> = { draw: (list, _textures, frame) => this.#drawShadows(list, frame.sprites, frame.camera) };
    /** The sprites lying flat on the floor (rugs, mats, doors): every one before the frame's first standing one. */
    readonly flatEntities : WorldDrawing<F> = {
        draw: (list, _textures, frame) => this.#drawEntities(list, frame.sprites, frame.camera, 0, frame.sprites.firstStanding),
    };
    /** The sprites standing up: the frame's first standing one and everything after it. */
    readonly standingEntities : WorldDrawing<F> = {
        draw: (list, _textures, frame) => this.#drawEntities(list, frame.sprites, frame.camera, frame.sprites.firstStanding, frame.sprites.count),
    };
    /**
     * Every sprite lying flat and turned by its facing (`lieTurned`), in place of the flat and standing drawings: a top-down
     * game's entities. Drawn with the look `turnedLook` (`SpriteEdit.look`: 0, the executor's own, unless a module's is set).
     */
    readonly turnedEntities : WorldDrawing<F> = {
        draw: (list, _textures, frame) => this.#drawTurned(list, frame.sprites, frame.camera),
    };
    /** The look the turned entities are drawn with (`GpuExecutor.addLook`): a module's lit sprites, or 0 for the executor's own. */
    turnedLook = 0;


    /** Says which pictures can be drawn now and where they stand (see PictureGate). */
    readonly #pictures : PictureGate;

    /** Plays each frame's list with `executor`; `pictures` says which pictures are ready (all of them where they're painted here). */
    /** The background, the shadows and the shake (the game's look). */
    readonly #look : RendererLook;

    /** Plays each frame's list with `executor`; `pictures` says which pictures are ready (all of them where they're painted here); `look` is the game's. */
    constructor(canvas : Canvas, textures : TextureLookup, executor : DrawExecutor, pictures : PictureGate = PAINTED_HERE, look : RendererLook = new RendererLook()) {
        this.#look = look;
        this.#canvas = canvas;
        this.#textures = textures;
        this.#executor = executor;
        this.#pictures = pictures;
    }

    /** What plays the frame's list. */
    get executor() : DrawExecutor {
        return this.#executor;
    }

    /**
     * Draws this in the world each frame, in layer order, lowest first: after everything added at a
     * lower layer or earlier at the same one. The renderer's own `shadows`, `flatEntities` and
     * `standingEntities` go in this way too, wherever the caller puts them.
     */
    addWorldDrawing(layer : number, drawing : WorldDrawing<F>) {
        this.#world = [...this.#world, { layer, order: this.#added++, drawing }].sort(byLayer);
    }

    /** Draws this on the screen each frame, over the whole world, in layer order as `addWorldDrawing`. */
    addScreenDrawing(layer : number, drawing : ScreenDrawing<F>) {
        this.#screen = [...this.#screen, { layer, order: this.#added++, drawing }].sort(byLayer);
    }

    /** The world's matrix the last frame was painted under: the camera's, with the shake (a, b, c, d, e, f). For whatever draws over the frame in world units with a canvas of its own (the debug view). */
    get worldMatrix() : ArrayLike<number> {
        return this.#worldMatrix;
    }

    shake(amount : number) {
        this.#shake = Math.max(this.#shake, amount);
    }

    /**
     * Paints a frame. `dt` is the game time it covers (tenths of a second), which fades the shake; a paint
     * with no step behind it (a resize, a zoom, the art repainted) leaves the shake as it is.
     */
    paint(frame : F, dt = 0) {
        const list = this.#list;
        const canvas = this.#canvas;
        const camera = frame.camera;
        const ratio = canvas.pixelRatio;
        list.reset();
        list.fill(this.#look.background);

        const scale = ratio * camera.zoom;
        const shakeX = (Math.random() - 0.5) * this.#shake * scale, shakeY = (Math.random() - 0.5) * this.#shake * scale;
        const look = this.#look;
        this.#shake = this.#shake > look.shakeStop ? this.#shake * look.shakeFade ** (dt * look.shakeFadesPerTick) : 0;
        const world = this.#worldMatrix;
        world[0] = world[3] = scale;
        world[4] = Math.round(-camera.left * scale + shakeX);
        world[5] = Math.round(-camera.top * scale + shakeY);
        list.space(Space.WORLD, scale, 0, 0, scale, world[4], world[5]);
        for (const { drawing } of this.#world) drawing.draw(list, this.#textures, frame);

        list.space(Space.SCREEN, ratio, 0, 0, ratio, 0, 0);
        for (const { drawing } of this.#screen) drawing.draw(list, canvas.width, canvas.height, this.#textures, frame);

        this.#executor.play(list, canvas.element.width, canvas.element.height);
    }

    #drawShadows(list : DrawList, sprites : SpriteSource, camera : ViewPose) {
        const look = this.#look;
        for (let i = 0; i < sprites.count; i++) {
            const sprite = sprites.at(i);
            const radius = sprite.shadowRadius;
            if (radius <= 0) continue;
            const texture = this.#textures.texture(sprite.sprite);
            const reach = Math.max(radius, texture?.width ?? 0);
            if (!isInView(camera, sprite, reach)) continue;
            // A picture not ready to draw has no shadow yet either.
            if (texture !== null && !this.#pictures.isReady(texture.standsLike ?? texture)) continue;
            const base = texture !== null ? this.#pictures.baseOf(texture) : null;
            if (texture === null || base === null) {
                list.ellipse(sprite.x, sprite.y + radius * 0.55, radius, radius * look.shadowFlatten, look.shadowColour);
            } else {
                // Under the bottom of what's drawn, on the ground: a hop (offsetY) or a lift (raise) leaves it behind.
                const flip = sprite.flipX ? -1 : 1;
                const x = sprite.x + base.centreX * sprite.scaleX * flip;
                const y = sprite.y - texture.liftY + texture.height / 2 - base.lift * sprite.scaleY;
                const radiusX = base.halfWidth * Math.abs(sprite.scaleX) + look.shadowOverhang;
                list.ellipse(x, y, radiusX, Math.min(radiusX * look.shadowFlatten, look.maxShadowDepth), look.shadowColour);
            }
        }
    }

    /** Draws the sprites from `from` up to (not including) `to`. */
    #drawEntities(list : DrawList, sprites : SpriteSource, camera : ViewPose, from : number, to : number) {
        for (let i = from; i < to; i++) {
            const sprite = sprites.at(i);
            const texture = this.#textures.texture(sprite.sprite);
            if (texture === null || sprite.opacity <= 0) continue;
            if (!isInView(camera, sprite, this.#reachOf(texture, sprite))) continue;
            this.#drawEntity(list, sprite, texture);
        }
    }

    /**
     * How far from a sprite's point its picture can be drawn, whatever its tilt or spin: from the point
     * to where it turns (its lift, raise and hop), then round that as far as the furthest corner of its
     * scaled box. Never less than its size, the reach it was always culled by.
     */
    #reachOf(texture : Texture, sprite : SpriteDraw) {
        const size = Math.max(texture.width, texture.height);
        const turnsAt = Math.abs(sprite.offsetY + sprite.raise - texture.liftY);
        // It turns half its unscaled height above its feet, and its scaled box runs from its feet up.
        const pivot = texture.height / 2;
        const across = Math.abs(sprite.scaleX) * texture.width / 2;
        const along = Math.max(pivot, Math.abs(pivot - sprite.scaleY * texture.height));
        const reach = turnsAt + Math.hypot(across, along);
        return reach > size ? reach : size;
    }

    #drawTurned(list : DrawList, sprites : SpriteSource, camera : ViewPose) {
        for (let i = 0; i < sprites.count; i++) {
            const sprite = sprites.at(i);
            const texture = this.#textures.texture(sprite.sprite);
            if (texture === null || sprite.opacity <= 0) continue;
            if (!isInView(camera, sprite, this.#reachOf(texture, sprite))) continue;
            lieTurned(list, sprite, texture, this.turnedLook);
        }
    }

    #drawEntity(list : DrawList, sprite : SpriteDraw, texture : Texture) {
        if (texture.listed !== null) standListed(list, sprite, texture, texture.listed);
        else standSprite(list, sprite, texture);
    }
}

/**
 * A sprite as the renderer draws it: its blur ghosts trailing behind, fading, then itself, then its flash over it.
 * Also for whatever stands a figure as an entity is stood (the painter gallery).
 */
export function standSprite(list : DrawList, sprite : SpriteDraw, texture : Texture) {
    const angle = sprite.spin + sprite.tilt;
    for (let ghost = sprite.blurGhosts; ghost >= 1; ghost--) {
        const fade = 1 - ghost / (sprite.blurGhosts + 1);
        drawUpright(list, sprite, texture, angle - ghost * sprite.blurStep).alpha(sprite.opacity * BLUR_GHOST_ALPHA * fade).grey(sprite.grey);
    }
    drawUpright(list, sprite, texture, angle).alpha(sprite.opacity).grey(sprite.grey);
    // A flash is a glow of its own, never greyed.
    if (sprite.flash > 0) drawUpright(list, sprite, texture, angle).alpha(sprite.flash).blend(Blend.ADD);
}

/**
 * A sprite lying flat and turned by its facing (`spin` and `tilt`), as a top-down game draws its entities: its box's
 * middle `liftY` ahead of its point (turning with it) and moved by its hop and raise, turned about its point, scaled and
 * mirrored about its box's middle; its ghosts trailing round, then itself, then its flash, as `standSprite` draws them.
 * Drawn with `look` (0, the executor's own).
 */
export function lieTurned(list : DrawList, sprite : SpriteDraw, texture : Texture, look = 0) {
    const angle = sprite.spin + sprite.tilt;
    for (let ghost = sprite.blurGhosts; ghost >= 1; ghost--) {
        const fade = 1 - ghost / (sprite.blurGhosts + 1);
        drawTurned(list, sprite, texture, angle - ghost * sprite.blurStep, look).alpha(sprite.opacity * BLUR_GHOST_ALPHA * fade).grey(sprite.grey);
    }
    drawTurned(list, sprite, texture, angle, look).alpha(sprite.opacity).grey(sprite.grey);
    if (sprite.flash > 0) drawTurned(list, sprite, texture, angle, look).alpha(sprite.flash).blend(Blend.ADD);
}

function drawTurned(list : DrawList, sprite : SpriteDraw, texture : Texture, angle : number, look : number) : SpriteEdit {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    // Its box's middle: `liftY` ahead of its point (up the picture, turned with it), then its hop and raise.
    const middleX = sprite.x + sin * texture.liftY;
    const middleY = sprite.y - cos * texture.liftY + sprite.offsetY + sprite.raise;
    const edit = list.sprite(texture, middleX - texture.width / 2, middleY - texture.height / 2, texture.width, texture.height)
        .turn(angle).scale(sprite.scaleX * (sprite.flipX ? -1 : 1), sprite.scaleY);
    return look === 0 ? edit : edit.look(look);
}

/** On its feet, turned about the middle of its unscaled box, then scaled and mirrored about its feet. */
function drawUpright(list : DrawList, sprite : SpriteDraw, texture : Texture, angle : number) : StoodEdit {
    return list.stood(texture, sprite.x, footLineOf(sprite, texture), angle, texture.height / 2, sprite.scaleX * (sprite.flipX ? -1 : 1), sprite.scaleY);
}

function footLineOf(sprite : SpriteDraw, texture : Texture) : number {
    return sprite.y + texture.footY + sprite.offsetY + sprite.raise;
}

/** `standSprite` for a picture drawn as its parts (`ListedPicture`): the same ghosts, body and flash, each its parts stood alike. */
export function standListed(list : DrawList, sprite : SpriteDraw, texture : Texture, listed : ListedPicture) {
    const angle = sprite.spin + sprite.tilt;
    const x = sprite.x, footLine = footLineOf(sprite, texture), pivot = texture.height / 2, scaleX = sprite.scaleX * (sprite.flipX ? -1 : 1), scaleY = sprite.scaleY;
    listed.prepare(list);
    for (let ghost = sprite.blurGhosts; ghost >= 1; ghost--) {
        const fade = 1 - ghost / (sprite.blurGhosts + 1);
        listed.stand(list, x, footLine, angle - ghost * sprite.blurStep, pivot, scaleX, scaleY, sprite.opacity * BLUR_GHOST_ALPHA * fade, sprite.grey, Blend.NORMAL);
    }
    listed.stand(list, x, footLine, angle, pivot, scaleX, scaleY, sprite.opacity, sprite.grey, Blend.NORMAL);
    if (sprite.flash > 0) listed.stand(list, x, footLine, angle, pivot, scaleX, scaleY, sprite.flash, 0, Blend.ADD);
}

/** Whether a sprite's point is on screen, give or take `reach`, by the camera's own sums (`Camera.isInCurrentView`). */
function isInView(camera : ViewPose, sprite : SpriteDraw, reach : number) {
    return isInViewAround(camera.x, camera.y, camera.screenCentreX, camera.screenCentreY, camera.zoom, sprite.x, sprite.y, reach);
}
