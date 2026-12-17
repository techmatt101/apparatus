import type { DrawList } from '../../client/render/draw/DrawList';

/**
 * A fixed number of particles, reused round robin: once the pool is full, each new particle takes
 * the place of the oldest one emitted, alive or not. Each frame they fall by their gravity, drift by
 * their velocity, turn by their spin and run down their life; they're drawn in pool order (a later
 * slot on top), each faded out over the last half of its life and filled in its own colour, by the
 * painter given for its shape. What the shapes are and how each looks is the caller's: the system
 * only asks the painter for a particle's shape to draw it.
 */

/** One particle. The painter for its shape reads whatever of it that shape needs. */
export interface Particle<Shape> {
    alive : boolean;
    shape : Shape;
    x : number;
    y : number;
    vx : number;
    vy : number;
    /** Added to `vy` every unit of time. */
    gravity : number;
    /** Time left, counting down to nothing. */
    life : number;
    /** The life it was emitted with. */
    maxLife : number;
    size : number;
    colour : string;
    /** Its colour as the draw list has colours (a `Colour`), for whoever emits it to work out once (0 until then). */
    tint : number;
    /** An angle that turns steadily over its life. */
    spin : number;
    /** Words it carries, for a shape that draws some; empty for the rest. */
    text : string;
}

/** Adds one live particle of a shape to the draw list, faded by `alpha` (its fade), in its colour. */
export type ParticlePainter<Shape> = (list : DrawList, particle : Readonly<Particle<Shape>>, alpha : number) => void;

export interface ParticleSystemOptions<Shape extends PropertyKey> {
    /** How many particles there can be at once. */
    readonly capacity : number;
    /** How each shape is added to the draw list, for `paint`. */
    readonly painters : Readonly<Record<Shape, ParticlePainter<Shape>>>;
    /** How far a particle moves per unit of velocity per unit of time. */
    readonly velocityScale : number;
    /** How fast `spin` turns per unit of time. */
    readonly spinRate : number;
}

/** A particle fades out over this last share of its life. */
const FADE_SHARE = 0.5;

/** How faded a particle is drawn: out over the last of its life. */
function fadeOf(particle : Readonly<Particle<PropertyKey>>) : number {
    return Math.min(particle.life / (particle.maxLife * FADE_SHARE), 1);
}

export class ParticleSystem<Shape extends PropertyKey> {
    readonly #capacity : number;
    readonly #painters : Readonly<Record<Shape, ParticlePainter<Shape>>>;
    readonly #velocityScale : number;
    readonly #spinRate : number;
    /** Grows one slot at a time with the first emits, then holds `capacity` slots for good. */
    readonly #particles : Particle<Shape>[] = [];
    #next = 0;

    constructor(options : ParticleSystemOptions<Shape>) {
        this.#capacity = options.capacity;
        this.#painters = options.painters;
        this.#velocityScale = options.velocityScale;
        this.#spinRate = options.spinRate;
    }

    /** How many particles are alive right now. */
    get count() {
        let alive = 0;
        for (let i = 0; i < this.#particles.length; i++) {
            if (this.#particles[i].alive) alive++;
        }
        return alive;
    }

    /**
     * Puts a new particle in the next slot, over whatever was there, and hands it back (to give it
     * `text`, say). Its `text` starts empty.
     */
    emit(shape : Shape, x : number, y : number, vx : number, vy : number, gravity : number, life : number, size : number, colour : string, spin : number) : Particle<Shape> {
        let particle = this.#particles[this.#next];
        if (!particle) {
            particle = { alive: false, shape, x: 0, y: 0, vx: 0, vy: 0, gravity: 0, life: 0, maxLife: 1, size: 1, colour: '', tint: 0, spin: 0, text: '' };
            this.#particles.push(particle);
        }
        this.#next = (this.#next + 1) % this.#capacity;
        particle.alive = true;
        particle.shape = shape;
        particle.x = x;
        particle.y = y;
        particle.vx = vx;
        particle.vy = vy;
        particle.gravity = gravity;
        particle.life = life;
        particle.maxLife = life;
        particle.size = size;
        particle.colour = colour;
        particle.tint = 0;
        particle.spin = spin;
        particle.text = '';
        return particle;
    }

    update(dt : number) {
        const particles = this.#particles;
        for (let i = 0; i < particles.length; i++) {
            const particle = particles[i];
            if (!particle.alive) continue;
            particle.life -= dt;
            if (particle.life <= 0) {
                particle.alive = false;
                continue;
            }
            particle.vy += particle.gravity * dt;
            particle.x += particle.vx * dt * this.#velocityScale;
            particle.y += particle.vy * dt * this.#velocityScale;
            particle.spin += dt * this.#spinRate;
        }
    }

    /** Adds every live particle to the draw list in pool order, by the list painter for its shape, faded over the last of its life. */
    paint(list : DrawList) {
        const painters = this.#painters;
        const particles = this.#particles;
        for (let i = 0; i < particles.length; i++) {
            const particle = particles[i];
            if (particle.alive) painters[particle.shape](list, particle, fadeOf(particle));
        }
    }
}
