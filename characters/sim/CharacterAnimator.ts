import { Random } from '../../contract/math/random';
import { Animator } from '../../sim/core/components/Animator';
import { Entity } from '../../sim/core/Entity';
import { Material } from '../../sim/core/components/Material';
import { Point } from '../../sim/geometry/Point';
import { Every } from '../../sim/util/Countdown';
import { Signal } from '../../sim/util/Signal';

const STEP_RATE = 1.6;
const BOB_HEIGHT = 3.5;
const SQUASH = 0.07;
const WADDLE = 0.1;
const LEAN = 0.08;
const TILT_EASE = 0.35;
const IDLE_BREATH_RATE = 0.35;
const IDLE_BREATH = 0.025;
const TIRED_BREATH_RATE = 1.4;
const TIRED_BREATH = 0.07;
const MIN_STRIDE = 0.4;
const FLASH_FADE = 0.45;
const BLINK_TIME = 1.3;
const MIN_BLINK_GAP : number = 25;
const MAX_BLINK_GAP : number = 55;

function blinkGap(random : Random) : number {
    return MIN_BLINK_GAP + random.next() * (MAX_BLINK_GAP - MIN_BLINK_GAP);
}

/** Swaps whichever face is showing (a sprite reference) for the same face in different clothes. */
export abstract class Dressing {
    abstract dress(face : number) : number;
}

/** A character's animator: a bob and a squash as it walks, a breath as it stands, a blink, a face to show. */
export class CharacterAnimator extends Animator {
    /** A face (a sprite reference) to show instead of the open and blinking ones, or 0 (NO_SPRITE) for none. */
    faceOverride : number = 0;
    /** Dresses whichever face is showing, or null to leave faces as they are. */
    dressing : Dressing | null = null;
    isTired : boolean = false;
    /** How much the walk sways side to side: 1 is a normal waddle, more is a wobbly totter. */
    waddle : number = 1;
    /** How quickly the feet go: more than 1 for little mincing steps. */
    stepPace : number = 1;
    /** A foot came down, where it stands. */
    readonly stepped : Signal<Point> = new Signal<Point>();

    private material : Material;
    private pos : Point;
    private lastX : number;
    private lastY : number;
    /** Its open face and its blink (sprite references), or 0 for an animator that leaves its face alone. */
    private openFace : number = 0;
    private blinkFace : number = 0;
    private readonly random : Random;
    private readonly blinks : Every;
    private blinkLeft : number = 0;

    /** `random` picks where in its step it starts and how long it goes between blinks. */
    constructor(pos : Point, material : Material, random : Random) {
        super();
        this.random = random;
        this.phase = random.next() * Math.PI * 2;
        this.blinks = new Every(MAX_BLINK_GAP, blinkGap(random));
        this.pos = pos;
        this.material = material;
        this.lastX = pos.x;
        this.lastY = pos.y;
    }

    /** Shows this face (a sprite reference), blinking with that one now and then. */
    useFaces(open : number, blink : number) : void {
        this.openFace = open;
        this.blinkFace = blink;
    }

    update(dt : number) : void {
        const dx = this.pos.x - this.lastX, dy = this.pos.y - this.lastY;
        this.lastX = this.pos.x;
        this.lastY = this.pos.y;
        const stride = Math.hypot(dx, dy);
        const material = this.material;
        if (dx < -MIN_STRIDE) material.flipX = true;
        if (dx > MIN_STRIDE) material.flipX = false;

        let targetTilt : number = 0;
        if (stride > MIN_STRIDE * dt) {
            const stepBefore = Math.floor(this.phase / Math.PI);
            this.phase += STEP_RATE * this.stepPace * dt * Math.min(stride / (dt || 1) / 20, 1.5);
            if (Math.floor(this.phase / Math.PI) !== stepBefore) {
                this.stepped.emit(this.pos);
            }
            const swing = Math.sin(this.phase);
            const step = Math.abs(swing);
            material.offsetY = -step * BOB_HEIGHT;
            material.scaleY = 1 - SQUASH + step * SQUASH * 2;
            material.scaleX = 1 + SQUASH - step * SQUASH * 2;
            const sideways = stride > 0 ? dx / stride : 0;
            targetTilt = swing * WADDLE * this.waddle + sideways * LEAN;
        } else {
            this.phase += (this.isTired ? TIRED_BREATH_RATE : IDLE_BREATH_RATE) * dt;
            const breath = Math.sin(this.phase) * (this.isTired ? TIRED_BREATH : IDLE_BREATH);
            material.offsetY = 0;
            material.scaleY = 1 + breath;
            material.scaleX = 1 - breath;
        }
        material.tilt += (targetTilt - material.tilt) * Math.min(TILT_EASE * dt * 3, 1);
        material.flash = Math.max(material.flash - FLASH_FADE * dt, 0);
        this.updateFace(dt);
    }

    reset() : void {
        this.lastX = this.pos.x;
        this.lastY = this.pos.y;
        this.faceOverride = 0;
    }

    private updateFace(dt : number) : void {
        if (this.openFace === 0) return;
        if (this.blinkLeft > 0) {
            this.blinkLeft -= dt;
        } else if (this.blinks.tick(dt)) {
            this.blinkLeft = BLINK_TIME;
            this.blinks.restart(blinkGap(this.random));
        }
        const face = this.faceOverride !== 0 ? this.faceOverride : this.blinkLeft > 0 ? this.blinkFace : this.openFace;
        const dressing = this.dressing;
        this.material.setSprite(dressing === null ? face : dressing.dress(face));
    }
}

/** The entity's animator as a character's (every animator in this game is one), or null if it has none. */
export function characterAnimatorOf(entity : Entity) : CharacterAnimator | null {
    const animator = entity.components.animator;
    return animator === null ? null : animator as CharacterAnimator;
}
