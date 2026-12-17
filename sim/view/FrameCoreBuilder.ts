import { Entity } from '../core/Entity';
import { ZIndexLayer } from '../core/level/ZIndexLayer';
import { DrawOrderSystem } from '../core/systems/DrawOrderSystem';
import { ChunkSource } from '../world/ChunkStreamer';
import { Camera } from './Camera';
import { HiddenSpots } from './HiddenSpots';
import { CameraPose } from '../../contract/frame/CameraPose';
import { FrameCore } from '../../contract/frame/FrameCore';
import { LoadedChunks } from '../../contract/frame/LoadedChunks';
import { SpriteList } from '../../contract/frame/SpriteList';
import { ChunkData } from '../../contract/world/chunk';

/**
 * Fills in the engine's part of a frame (`FrameCore`) for a world as it is now: the time and whether it's stopped,
 * the camera's pose, the chunks loaded, then every entity wearing something, in the order the draw order left them,
 * less any whose material is off or that stand somewhere `hidden`. It only reads: building a frame any number of
 * times, or never, changes nothing. A game's own frame builder calls it first, then adds its own records.
 */
export class FrameCoreBuilder<D extends ChunkData> {
    private readonly camera : Camera;
    private readonly chunks : ChunkSource<D>;
    private readonly drawOrder : DrawOrderSystem;
    private readonly hidden : HiddenSpots | null;

    constructor(camera : Camera, chunks : ChunkSource<D>, drawOrder : DrawOrderSystem, hidden : HiddenSpots | null) {
        this.camera = camera;
        this.chunks = chunks;
        this.drawOrder = drawOrder;
        this.hidden = hidden;
    }

    /** Fills in `frame`'s engine part, covering `dt` of game time (0 for a repaint with no step behind it). */
    build(frame : FrameCore, dt : number, isPaused : boolean) : void {
        frame.dt = dt;
        frame.isPaused = isPaused;
        describeCamera(this.camera, frame.camera);
        describeChunks(this.chunks.chunks(), frame.chunks);
        describeSprites(this.drawOrder.entities, this.hidden, frame.sprites);
    }
}

/** Lists the chunks loaded, in the order they're kept. */
export function describeChunks<D extends ChunkData>(list : readonly D[], loaded : LoadedChunks) : void {
    for (let i = 0; i < list.length; i++) {
        if (i === loaded.cx.length) {
            loaded.cx.push(0);
            loaded.cy.push(0);
        }
        loaded.cx[i] = list[i].cx;
        loaded.cy[i] = list[i].cy;
    }
    loaded.count = list.length;
}

/** Copies where the camera is into the frame's pose. */
export function describeCamera(camera : Camera, pose : CameraPose) : void {
    pose.x = camera.pos.x;
    pose.y = camera.pos.y;
    pose.screenCentreX = camera.screenCentre.x;
    pose.screenCentreY = camera.screenCentre.y;
    pose.zoom = camera.zoom;
    pose.uiScale = camera.uiScale;
    pose.left = camera.view.left;
    pose.top = camera.view.top;
    pose.right = camera.view.right;
    pose.bottom = camera.view.bottom;
    const target = camera.target;
    pose.hasTarget = target !== null;
    pose.targetX = target === null ? 0 : target.x;
    pose.targetY = target === null ? 0 : target.y;
}

/** Whether an entity (one with a material, as all a draw order keeps have) is drawn at all: it and its material both on. */
function isWorn(entity : Entity) : boolean {
    return entity.active && entity.components.material!.active;
}

/**
 * One instance for each entity drawn (each has a material), in the order given, less any standing somewhere hidden. The flat
 * ones are those before the first entity drawn whose layer is above the background's, found in the whole
 * list before anything is left out (the order isn't always sorted: something added since the last sort,
 * a layer changed after it, nothing sorted while paused), so the split falls where it always did.
 */
export function describeSprites(entities : Entity[], hidden : HiddenSpots | null, list : SpriteList) : void {
    let firstStandingAt : number = entities.length;
    for (let i = 0; i < entities.length; i++) {
        const entity = entities[i];
        if (isWorn(entity) && entity.components.material!.zIndex > ZIndexLayer.BACKGROUND) {
            firstStandingAt = i;
            break;
        }
    }
    list.count = 0;
    let firstStanding : number = -1;
    for (let i = 0; i < entities.length; i++) {
        const entity = entities[i];
        if (i === firstStandingAt) firstStanding = list.count;
        if (!isWorn(entity)) continue;
        const pos = entity.pos;
        if (hidden !== null && hidden.isHiddenAt(pos.x, pos.y)) continue;
        const material = entity.components.material!;
        const instance = list.next();
        instance.x = pos.x;
        instance.y = pos.y;
        instance.sprite = material.sprite;
        instance.shadowRadius = material.shadowRadius;
        instance.flipX = material.flipX;
        instance.scaleX = material.scaleX;
        instance.scaleY = material.scaleY;
        instance.opacity = material.opacity;
        instance.offsetY = material.offsetY;
        instance.raise = material.raise;
        instance.spin = material.spin;
        instance.tilt = material.tilt;
        instance.flash = material.flash;
        instance.blurGhosts = material.blurGhosts;
        instance.blurStep = material.blurStep;
        instance.grey = material.grey;
    }
    list.firstStanding = firstStanding < 0 ? list.count : firstStanding;
}
