import { describe, expect, it } from 'vitest';
import { Camera, MAX_ZOOM, MIN_ZOOM } from './Camera';
import { Vector } from '../geometry/Vector';
import { CHUNK_SIZE } from '../../contract/world/constants';

const SCREEN_CENTRE = { x: 600, y: 300 };

function cameraAt(x : number, y : number, zoom = 1) {
    const camera = new Camera(SCREEN_CENTRE);
    camera.zoom = zoom;
    camera.setTarget(new Vector(x, y));
    camera.jumpToTarget();
    return camera;
}

describe('Camera', () => {
    it('jumps to its target and exposes world view bounds', () => {
        const camera = cameraAt(1000, 500);
        expect(camera.view).toEqual({ left: 400, top: 200, right: 1600, bottom: 800 });
    });

    it('shows more of the world when zoomed out', () => {
        const camera = cameraAt(0, 0, 0.5);
        expect(camera.halfView).toMatchObject({ x: 1200, y: 600 });
        expect(camera.isInCurrentView({ x: 1100, y: 0 })).toBe(true);
        expect(camera.isInCurrentView({ x: 1300, y: 0 })).toBe(false);
    });

    it('treats a margin as extra distance beyond the screen edge', () => {
        const camera = cameraAt(0, 0);
        expect(camera.isInCurrentView({ x: 650, y: 0 })).toBe(false);
        expect(camera.isInCurrentView({ x: 650, y: 0 }, 64)).toBe(true);
    });

    describe('says whether a box or a chunk is on screen, edges included, over a grid', () => {
        /** Cameras at exact zooms and places, so the plain sums below come out exact too. */
        function* gridCameras() {
            for (const zoom of [0.5, 1, 1.25, 2]) {
                const halfWidth = SCREEN_CENTRE.x / zoom, halfHeight = SCREEN_CENTRE.y / zoom;
                const places = [
                    { x: 0, y: 0 }, { x: 1000.5, y: -250.25 }, { x: -7 * CHUNK_SIZE + 3, y: 11 * CHUNK_SIZE - 40 },
                    // A chunk's edge exactly on each edge of the view.
                    { x: 4 * CHUNK_SIZE + halfWidth, y: -2 * CHUNK_SIZE + halfHeight },
                    { x: 4 * CHUNK_SIZE - halfWidth, y: -2 * CHUNK_SIZE - halfHeight },
                ];
                for (const place of places) yield cameraAt(place.x, place.y, zoom);
            }
        }

        /** Whether two spans share any of their length, ends included. */
        const overlaps = (from : number, to : number, viewFrom : number, viewTo : number) => Math.max(from, viewFrom) <= Math.min(to, viewTo);

        it('a box, with the margin growing the view all round', () => {
            let inView = 0, outOfView = 0;
            for (const camera of gridCameras()) {
                const { left, top, right, bottom } = camera.view;
                for (const margin of [0, 42, -10]) {
                    const xs = [left, right, left - margin, right + margin, (left + right) / 2, left - 500, right + 500];
                    const ys = [top, bottom, top - margin, bottom + margin, (top + bottom) / 2, top - 500, bottom + 500];
                    for (const x of xs) {
                        for (const y of ys) {
                            for (const [width, height] of [[0, 0], [30, 0], [0, 34], [30, 34]]) {
                                for (const [boxLeft, boxTop] of [[x, y], [x - width, y - height], [x - 0.25, y + 0.25], [x - width - 0.25, y - height + 0.25]]) {
                                    const expected = overlaps(boxLeft, boxLeft + width, left - margin, right + margin)
                                        && overlaps(boxTop, boxTop + height, top - margin, bottom + margin);
                                    expect(camera.isBoxInCurrentView(boxLeft, boxTop, boxLeft + width, boxTop + height, margin)).toBe(expected);
                                    if (expected) inView++;
                                    else outOfView++;
                                }
                            }
                        }
                    }
                }
            }
            expect(inView).toBeGreaterThan(1000);
            expect(outOfView).toBeGreaterThan(1000);
        });

        it('a chunk, by its square', () => {
            let inView = 0, outOfView = 0;
            for (const camera of gridCameras()) {
                const left = camera.pos.x - camera.halfView.x, right = camera.pos.x + camera.halfView.x;
                const top = camera.pos.y - camera.halfView.y, bottom = camera.pos.y + camera.halfView.y;
                for (let cx = Math.floor(left / CHUNK_SIZE) - 2; cx <= Math.floor(right / CHUNK_SIZE) + 2; cx++) {
                    for (let cy = Math.floor(top / CHUNK_SIZE) - 2; cy <= Math.floor(bottom / CHUNK_SIZE) + 2; cy++) {
                        const expected = overlaps(cx * CHUNK_SIZE, (cx + 1) * CHUNK_SIZE, left, right)
                            && overlaps(cy * CHUNK_SIZE, (cy + 1) * CHUNK_SIZE, top, bottom);
                        expect(camera.isChunkInCurrentView(cx, cy)).toBe(expected);
                        if (expected) inView++;
                        else outOfView++;
                    }
                }
            }
            expect(inView).toBeGreaterThan(50);
            expect(outOfView).toBeGreaterThan(50);
        });

        it('a chunk just touching the edge counts, one a hair further does not', () => {
            const zoom = 1.25, halfWidth = SCREEN_CENTRE.x / zoom;
            // The view's left edge on the right edge of chunk 3.
            const camera = cameraAt(4 * CHUNK_SIZE + halfWidth, 0, zoom);
            expect(camera.isChunkInCurrentView(3, 0)).toBe(true);
            expect(camera.isChunkInCurrentView(2, 0)).toBe(false);
            camera.pos.x += 0.5;
            expect(camera.isChunkInCurrentView(3, 0)).toBe(false);
        });
    });

    it('also counts the view around the target it is moving towards', () => {
        const camera = cameraAt(0, 0);
        camera.setTarget(new Vector(5000, 0));
        expect(camera.isInCurrentView({ x: 5000, y: 0 })).toBe(false);
        expect(camera.isInCurrentOrUpcomingView({ x: 5000, y: 0 })).toBe(true);
    });

    it('eases towards its target without ever overshooting', () => {
        const camera = cameraAt(0, 0);
        const target = new Vector(500, -2000);
        camera.setTarget(target);
        for (let frame = 0; frame < 50; frame++) {
            camera.update(1);
            expect(camera.pos.x).toBeLessThanOrEqual(500);
            expect(camera.pos.y).toBeGreaterThanOrEqual(-2000);
        }
        expect(camera.pos.x).toBeCloseTo(500, 0);
        expect(camera.pos.y).toBeCloseTo(-2000, 0);
    });

    it('eases towards its target once per update without ever overshooting, when told to follow so', () => {
        const camera = cameraAt(0, 0);
        camera.followsOncePerUpdate = true;
        camera.setTarget(new Vector(500, -2000));
        for (let frame = 0; frame < 50; frame++) {
            camera.update(1);
            expect(camera.pos.x).toBeLessThanOrEqual(500);
            expect(camera.pos.y).toBeGreaterThanOrEqual(-2000);
        }
        expect(camera.pos.x).toBeCloseTo(500, 0);
        expect(camera.pos.y).toBeCloseTo(-2000, 0);
    });

    describe('follows at the same pace whatever the frame rate', () => {
        const FRAME_60HZ = 1 / 6, FRAME_120HZ = 1 / 12, FRAME_30HZ = 1 / 3;

        /** A camera at the origin, its target this far along x. */
        function retargeted(distance : number) {
            const camera = cameraAt(0, 0);
            camera.setTarget(new Vector(distance, 0));
            return camera;
        }

        it('moves as it always did in one 60 Hz frame', () => {
            const far = retargeted(200);
            far.update(FRAME_60HZ);
            expect(200 - far.pos.x).toBeCloseTo(120, 9);
            const near = retargeted(100);
            near.update(FRAME_60HZ);
            expect(100 - near.pos.x).toBeCloseTo(90, 9);
        });

        it('moves in a long frame as far as in as many 60 Hz frames, against a still target', () => {
            for (const distance of [40, 100, 200, 300]) {
                const stepped = retargeted(distance);
                for (let i = 0; i < 6; i++) {
                    stepped.update(FRAME_60HZ);
                    if (i === 1) {
                        const twice = retargeted(distance);
                        twice.update(FRAME_30HZ);
                        expect(twice.pos.x).toBe(stepped.pos.x);
                    }
                }
                const once = retargeted(distance);
                once.update(1);
                expect(once.pos.x).toBe(stepped.pos.x);
            }
        });

        it('moves in two 120 Hz frames within a few percent of one 60 Hz frame, up to 100 px away', () => {
            for (const distance of [5, 20, 50, 80, 100]) {
                const at60 = retargeted(distance);
                at60.update(FRAME_60HZ);
                const at120 = retargeted(distance);
                at120.update(FRAME_120HZ);
                at120.update(FRAME_120HZ);
                const left60 = distance - at60.pos.x, left120 = distance - at120.pos.x;
                expect(Math.abs(left120 - left60) / left60).toBeLessThan(0.03);
            }
        });

        it('never overshoots, at any frame length, from near or far', () => {
            for (const dt of [FRAME_120HZ, FRAME_60HZ, FRAME_30HZ, 0.5, 1]) {
                for (const distance of [1, 50, 182, 250, 316, 317, 400, 1000, 5000]) {
                    for (const sign of [1, -1]) {
                        const target = sign * distance;
                        const camera = retargeted(target);
                        let left = distance;
                        for (let frame = 0; frame < 200; frame++) {
                            camera.update(dt);
                            expect(Math.sign(target - camera.pos.x)).not.toBe(-sign);
                            expect(Math.abs(target - camera.pos.x)).toBeLessThanOrEqual(left);
                            left = Math.abs(target - camera.pos.x);
                        }
                    }
                }
            }
        });

        it('holds still for a frame with no time in it', () => {
            const camera = retargeted(200);
            camera.update(0);
            expect(camera.pos.x).toBe(0);
            expect(camera.pos.y).toBe(0);
        });

        it('lands a far retarget in a single 120 Hz frame', () => {
            const camera = retargeted(1000);
            camera.update(FRAME_120HZ);
            expect(camera.pos.x).toBe(1000);
        });

        it('lags a moving target by much the same at 30, 60 and 120 Hz', () => {
            const SPEED = 12;
            const lagAt = (dt : number) => {
                const target = new Vector(0, 0);
                const camera = cameraAt(0, 0);
                camera.setTarget(target);
                // As in a game frame: the target moves, then the camera follows.
                for (let time = 0; time < 300; time += dt) {
                    target.x += SPEED * dt;
                    camera.update(dt);
                }
                return target.x - camera.pos.x;
            };
            const lag60 = lagAt(FRAME_60HZ);
            expect(lag60).toBeGreaterThan(50);
            // Measured just after the camera has followed, a long frame shows a little less lag than a short one
            // (about the target's travel in a frame: 30 and 120 Hz differ by some 3.5% between them), so each is
            // held to the 60 Hz lag.
            for (const dt of [FRAME_30HZ, FRAME_120HZ]) {
                expect(Math.abs(lagAt(dt) - lag60) / lag60).toBeLessThan(0.03);
            }
        });

        it('closes a sudden retarget of a few hundred px differently at 120 Hz: a known limit', () => {
            // The ease is cubic in the distance, so far from linear here: a whole 60 Hz step from 300 px
            // closes to 30 px, while two half steps close only to about 143 px. From 450 px or more, both
            // land at once; under about 180 px, they agree closely (above). Matching exactly would need a
            // fixed timestep. Pinned so a change to it is seen.
            const at60 = retargeted(300);
            at60.update(FRAME_60HZ);
            expect(300 - at60.pos.x).toBeCloseTo(30, 9);
            const at120 = retargeted(300);
            at120.update(FRAME_120HZ);
            at120.update(FRAME_120HZ);
            expect(300 - at120.pos.x).toBeCloseTo(142.539375, 6);
            for (const distance of [450, 600]) {
                const fast = retargeted(distance);
                fast.update(FRAME_120HZ);
                fast.update(FRAME_120HZ);
                expect(fast.pos.x).toBe(distance);
            }
        });
    });

    it('keeps zoom within its limits', () => {
        const camera = cameraAt(0, 0);
        camera.zoomBy(-10);
        expect(camera.zoom).toBe(MIN_ZOOM);
        camera.zoomBy(10);
        expect(camera.zoom).toBe(MAX_ZOOM);
        expect(camera.halfView.x).toBe(SCREEN_CENTRE.x / MAX_ZOOM);
    });

    it('converts screen pixels to world positions, respecting zoom', () => {
        const camera = cameraAt(100, 100, 2);
        const world = camera.screenToWorld({ x: 600, y: 300 }, new Vector(0, 0));
        expect(world).toMatchObject({ x: 100, y: 100 });
        expect(camera.screenToWorld({ x: 0, y: 0 }, new Vector(0, 0))).toMatchObject({ x: -200, y: -50 });
    });

    it('pulls the view back for a lookout, easing out and back in again', () => {
        const camera = cameraAt(0, 0);
        camera.widen(0.5);
        camera.update(1);
        expect(camera.zoom).toBeLessThan(1);
        expect(camera.zoom).toBeGreaterThan(0.5);
        for (let i = 0; i < 40; i++) camera.update(1);
        expect(camera.zoom).toBeCloseTo(0.5);
        expect(camera.halfView.x).toBeCloseTo(1200);
        // A resize meanwhile keeps the lookout's view.
        camera.resize(SCREEN_CENTRE, 2);
        expect(camera.zoom).toBeCloseTo(1);
        camera.widen(1);
        for (let i = 0; i < 40; i++) camera.update(1);
        expect(camera.zoom).toBeCloseTo(2);
    });

    it('pulls back just far enough to show an area, never in past normal, and comes back with widen(1)', () => {
        const camera = cameraAt(0, 0);
        camera.widenToShow(1200, 300);
        expect(camera.widening).toBeCloseTo(0.5);
        for (let i = 0; i < 40; i++) camera.update(1);
        expect(camera.halfView.x).toBeCloseTo(1200);
        expect(camera.halfView.y).toBeGreaterThanOrEqual(300);
        // Asked again every frame, it stays put.
        for (let i = 0; i < 10; i++) {
            camera.widenToShow(1200, 300);
            camera.update(1);
        }
        expect(camera.halfView.x).toBeCloseTo(1200);
        // A taller area than fits is what decides it.
        camera.widenToShow(100, 900);
        expect(camera.widening).toBeCloseTo(1 / 3);
        // Something already on screen needs no pulling back.
        camera.widenToShow(200, 100);
        expect(camera.widening).toBe(1);
        // After a resize (say a phone turned on its side), asking again fits the new screen.
        camera.widenToShow(1200, 300);
        for (let i = 0; i < 40; i++) camera.update(1);
        camera.resize({ x: 300, y: 600 }, 1);
        camera.widenToShow(1200, 300);
        for (let i = 0; i < 40; i++) camera.update(1);
        expect(camera.halfView.x).toBeCloseTo(1200);
        expect(camera.halfView.y).toBeCloseTo(2400);
        camera.widen(1);
        for (let i = 0; i < 40; i++) camera.update(1);
        expect(camera.zoom).toBeCloseTo(1);
        expect(camera.widening).toBe(1);
    });

    it('follows once per update whatever the dt when told to', () => {
        const camera = cameraAt(0, 0);
        camera.followsOncePerUpdate = true;
        camera.setTarget(new Vector(100, 0));
        camera.update(0.5);
        expect(camera.pos.x).toBe(10);
        camera.update(3);
        expect(camera.pos.x).toBe(10 + 90 * 90 * 90 * 0.00001);
    });
});
