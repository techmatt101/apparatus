import { Component } from '../../sim/core/components/Component';
import { ComponentDirectory } from '../../sim/core/components/ComponentDirectory';
import { Light } from './Light';

const STEADY : number = 0.9;
const HUM : number = 0.06;
const HUM_SPEED : number = 2.3;
const FLUTTER : number = 0.04;
const FLUTTER_SPEED : number = 11.7;
const DROPOUT_SPEED : number = 0.11;
const DROPOUT_THRESHOLD : number = 0.995;
const DROPOUT_DIM : number = 0.35;
const STUTTER_SPEED : number = 40;
const SEED_PHASE_SPREAD : number = 7;

/**
 * How bright a flickering light is at `time` (seconds of its own), as a share of its brightness: a hum close to full and a
 * flutter over it, now and then a dim stutter. `seed` sets it apart from other lights. Never above 1.
 */
export function flickerAt(time : number, seed : number) : number {
    const isDroppingOut = Math.sin(time * DROPOUT_SPEED + seed * SEED_PHASE_SPREAD) > DROPOUT_THRESHOLD;
    if (isDroppingOut) {
        return DROPOUT_DIM + DROPOUT_DIM * Math.abs(Math.sin(time * STUTTER_SPEED));
    }
    return STEADY + HUM * Math.sin(time * HUM_SPEED + seed) + FLUTTER * Math.sin(time * FLUTTER_SPEED + seed * 3);
}

/** Makes a light flicker round a brightness (`flickerAt`): sets its intensity as it's made, each update and when reset. */
export class Flicker extends Component {
    private light : Light;
    private brightness : number;
    private seed : number;
    private time : number = 0;

    constructor(light : Light, brightness : number, seed : number = 0) {
        super();
        this.light = light;
        this.brightness = brightness;
        this.seed = seed;
        this.show();
    }

    update(dt : number) : void {
        this.time += dt;
        this.show();
    }

    /** Back to the start of its flicker. */
    reset() : void {
        this.time = 0;
        this.show();
    }

    build(components : ComponentDirectory) : void {
        components.toGameSlot(this);
    }

    private show() : void {
        this.light.intensity = this.brightness * flickerAt(this.time, this.seed);
    }
}
