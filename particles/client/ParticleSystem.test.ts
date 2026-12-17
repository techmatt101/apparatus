import { describe, expect, it } from 'vitest';
import { DrawList } from '../../client/render/draw/DrawList';
import { ParticleSystem, type Particle, type ParticlePainter } from './ParticleSystem';

enum Shape { DOT, RING }

/** A system whose painters note down what they were asked to draw, and with what alpha. */
function system(capacity = 4) {
    const painted : Array<{ shape : Shape; colour : string; alpha : number }> = [];
    const painter = (shape : Shape) : ParticlePainter<Shape> => (_list, particle, alpha) => {
        painted.push({ shape, colour: particle.colour, alpha });
    };
    const particles = new ParticleSystem<Shape>({
        capacity,
        painters: { [Shape.DOT]: painter(Shape.DOT), [Shape.RING]: painter(Shape.RING) },
        velocityScale: 4,
        spinRate: 0.5,
    });
    return { particles, painted };
}

function dot(particles : ParticleSystem<Shape>, colour : string, life = 10) : Particle<Shape> {
    return particles.emit(Shape.DOT, 0, 0, 0, 0, 0, life, 1, colour, 0);
}

describe('a particle system', () => {
    it('holds up to its capacity, then reuses the oldest slot round robin, alive or not', () => {
        const { particles, painted } = system(3);
        const first = dot(particles, 'a');
        dot(particles, 'b');
        dot(particles, 'c');
        expect(particles.count).toBe(3);

        const fourth = dot(particles, 'd');
        expect(fourth).toBe(first);
        expect(particles.count).toBe(3);
        dot(particles, 'e');

        particles.paint(new DrawList());
        expect(painted.map((p) => p.colour)).toEqual(['d', 'e', 'c']);
    });

    it('runs down each life and lets a particle go when it reaches nothing', () => {
        const { particles } = system();
        const short = dot(particles, 'short', 2);
        const long = dot(particles, 'long', 5);
        particles.update(1);
        expect(short.life).toBe(1);
        expect(particles.count).toBe(2);
        particles.update(1);
        expect(short.alive).toBe(false);
        expect(long.alive).toBe(true);
        expect(particles.count).toBe(1);
        particles.update(3);
        expect(particles.count).toBe(0);
    });

    it('pulls velocity by gravity before moving, scaled, and turns the spin', () => {
        const { particles } = system();
        const particle = particles.emit(Shape.RING, 10, 20, 1, -2, 0.5, 10, 1, '#fff', 0.25);
        particles.update(2);
        expect(particle.vy).toBe(-1);
        expect(particle.x).toBe(10 + 1 * 2 * 4);
        expect(particle.y).toBe(20 + -1 * 2 * 4);
        expect(particle.spin).toBe(0.25 + 2 * 0.5);
        expect(particle.maxLife).toBe(10);
    });

    it('paints each live particle once in pool order, by its shape, faded over its last half', () => {
        const { particles, painted } = system();
        particles.emit(Shape.RING, 0, 0, 0, 0, 0, 10, 1, 'red', 0);
        dot(particles, 'dead', 1);
        particles.emit(Shape.DOT, 0, 0, 0, 0, 0, 4, 1, 'blue', 0);
        particles.update(1);

        const list = new DrawList();
        particles.paint(list);
        expect(painted).toEqual([
            { shape: Shape.RING, colour: 'red', alpha: 1 },
            { shape: Shape.DOT, colour: 'blue', alpha: 1 },
        ]);

        painted.length = 0;
        particles.update(2.5);
        particles.paint(list);
        expect(painted.map((p) => p.alpha)).toEqual([1, 0.5 / 2]);
    });

    it('gives each new particle empty text, whatever its slot carried before', () => {
        const { particles } = system(1);
        dot(particles, 'a').text = 'Hello';
        expect(dot(particles, 'b').text).toBe('');
    });
});
