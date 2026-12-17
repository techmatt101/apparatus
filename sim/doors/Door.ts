import { Component } from '../core/components/Component';
import { ComponentDirectory } from '../core/components/ComponentDirectory';
import { Material } from '../core/components/Material';
import { Signal0 } from '../util/Signal';
import { TileWriter } from '../world/solidTiles';
import { TileType } from '../../contract/world/TileType';

/** How long a door takes to swing open, in game time (tenths of a second). */
export const DOOR_SWING_TIME : number = 5;
/** How far the door bounces back off the wall before settling, as a share of the swing. */
const BOUNCE_BACK = 0.6;

/** How long a locked door takes to swing open and shut again when someone with the key lets themselves through (see flap). */
export const DOOR_FLAP_TIME : number = DOOR_SWING_TIME * 2;
/** How long a door shakes in its frame when someone works its handle (see rattle). */
export const DOOR_RATTLE_TIME : number = 3;
/** How far a rattled door jumps open in its frame, as a share of the full swing: a crack, never enough to pass. */
const RATTLE_SWING = 0.12;

/** What a door's tag is when the game hasn't marked it (see Door.tag). */
export const NO_DOOR_TAG : number = -1;

export class DoorTile {
    x! : number;
    y! : number;
}

/** A swing that slams open, bounces off the wall and settles. 0 at the start, 1 at the end. */
export function swingEase(t : number) : number {
    const n = 7.5625, d = 2.75;
    let bounce : number;
    if (t < 1 / d) {
        return n * t * t;
    } else if (t < 2 / d) {
        t -= 1.5 / d;
        bounce = n * t * t + 0.75;
    } else if (t < 2.5 / d) {
        t -= 2.25 / d;
        bounce = n * t * t + 0.9375;
    } else {
        t -= 2.625 / d;
        bounce = n * t * t + 0.984375;
    }
    return 1 - (1 - bounce) * BOUNCE_BACK;
}

export class Door extends Component {
    isOpen : boolean = false;
    /** How far open the door is drawn: 0 shut, 1 wide open. */
    swing : number = 0;
    /** A number the game marks this door with (see DoorStyle.tag), or NO_DOOR_TAG for an unmarked door. */
    tag : number = NO_DOOR_TAG;
    /** A locked door won't open, just rattles. */
    isLocked : boolean = false;
    /**
     * A hidden door that hasn't been found yet: shut, it's plain wall (its tiles are WALL, not DOOR, so
     * it's solid, blocks sight and is never walked through) and bumping it only knocks. Only `reveal()`
     * opens it.
     */
    isHidden : boolean = false;

    private material : Material;
    private tileMap : TileWriter;
    private tilesValue : DoorTile[] = [];
    /** The sprite references of its swing, from shut to wide open. */
    private frames : readonly number[] = [];
    private swingTime : number = DOOR_SWING_TIME;
    private flapTime : number = DOOR_FLAP_TIME;
    private rattleTime : number = DOOR_RATTLE_TIME;
    /** Whether the swing under way is shutting the door rather than opening it. */
    private isShutting : boolean = false;
    /** It swung open or shut. */
    readonly toggled : Signal0 = new Signal0();
    /** Someone tried to open it while it was locked. */
    readonly rattled : Signal0 = new Signal0();
    /** Someone bumped it while it was still hidden (see isHidden): just a knock on the wall. */
    readonly knocked : Signal0 = new Signal0();

    constructor(material : Material, tileMap : TileWriter) {
        super();
        this.material = material;
        this.tileMap = tileMap;
    }

    get tiles() : readonly DoorTile[] {
        return this.tilesValue;
    }

    /** Hangs the door over these tiles, already open or shut (no swing). A door that hides in the wall is hidden while it's shut. */
    fit(tiles : DoorTile[], frames : readonly number[], isOpen : boolean, tag : number = NO_DOOR_TAG, hidesWhenShut : boolean = false) : void {
        this.tilesValue = tiles;
        this.frames = frames;
        this.tag = tag;
        this.isHidden = hidesWhenShut && !isOpen;
        this.isLocked = this.isHidden;
        this.swingTime = DOOR_SWING_TIME;
        this.flapTime = DOOR_FLAP_TIME;
        this.rattleTime = DOOR_RATTLE_TIME;
        this.isShutting = false;
        this.swing = isOpen ? 1 : 0;
        this.setOpen(isOpen);
        this.showSwing();
    }

    /** Swings the door open. The doorway clears straight away; the animation just catches up. */
    open() : void {
        if (this.isOpen) return;
        if (this.isHidden) {
            this.knocked.emit();
            return;
        }
        if (this.isLocked) {
            this.rattled.emit();
            return;
        }
        this.setOpen(true);
        this.swingTime = 0;
        this.isShutting = false;
        this.toggled.emit();
    }

    /**
     * Swings the door shut again. The doorway is blocked straight away (the animation just catches up),
     * so whoever shuts it checks first that nobody's standing in it. A shut door opens again as ever.
     */
    close() : void {
        if (!this.isOpen || this.isHidden) return;
        this.setOpen(false);
        this.swingTime = 0;
        this.isShutting = true;
        this.toggled.emit();
    }

    /** Shakes in its frame, only for show: someone on the far side is working the handle. The doorway stays closed. */
    rattle() : void {
        if (this.isOpen || this.isHidden) return;
        this.rattleTime = 0;
    }

    /** A hidden door found at last (its switch pulled): it stops being wall, and opens, for good. */
    reveal() : void {
        if (!this.isHidden) return;
        this.isHidden = false;
        this.isLocked = false;
        this.open();
    }

    /** Swings open and shut again, only for show: the doorway stays closed throughout. */
    flap() : void {
        if (this.isOpen || this.isHidden) return;
        this.flapTime = 0;
    }

    private setOpen(isOpen : boolean) : void {
        this.isOpen = isOpen;
        const tileType = isOpen ? TileType.FLOOR : this.isHidden ? TileType.WALL : TileType.DOOR;
        const tiles = this.tilesValue;
        for (let i = 0; i < tiles.length; i++) {
            this.tileMap.setTile(tiles[i].x, tiles[i].y, tileType);
        }
    }

    private showSwing() : void {
        const frames = this.frames;
        if (frames.length === 0) return;
        const index = i32(Math.round(this.swing * (frames.length - 1)));
        this.material.setSprite(frames[i32(Math.min(Math.max(index, 0), frames.length - 1))]);
    }

    update(dt : number) : void {
        if (this.rattleTime < DOOR_RATTLE_TIME && !this.isOpen) {
            this.rattleTime = Math.min(this.rattleTime + dt, DOOR_RATTLE_TIME);
            this.swing = RATTLE_SWING * Math.abs(Math.sin(Math.PI * 3 * this.rattleTime / DOOR_RATTLE_TIME));
            this.showSwing();
            return;
        }
        if (this.flapTime < DOOR_FLAP_TIME) {
            this.flapTime = Math.min(this.flapTime + dt, DOOR_FLAP_TIME);
            this.swing = Math.sin(Math.PI * this.flapTime / DOOR_FLAP_TIME);
            this.showSwing();
            return;
        }
        if (this.swingTime >= DOOR_SWING_TIME) return;
        this.swingTime = Math.min(this.swingTime + dt, DOOR_SWING_TIME);
        // Shutting is the same swing run backwards: it slams to and bounces off the frame.
        const eased = swingEase(this.swingTime / DOOR_SWING_TIME);
        this.swing = this.isShutting ? 1 - eased : eased;
        this.showSwing();
    }

    build(components : ComponentDirectory) : void {
        components.door = this;
    }
}
