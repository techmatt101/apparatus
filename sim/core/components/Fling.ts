import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { Material } from './Material';
import { Point } from '../../geometry/Point';
import { slideAgainstWalls, SolidTiles, Velocity, WallBounce } from '../../world/solidTiles';
import { Signal0 } from '../../util/Signal';

const GRAVITY : number = 9;
const FLOOR_BOUNCE = 0.5;
const WALL_BOUNCE = 0.65;
const GROUND_FRICTION = 0.28;
const AIR_DRAG = 0.04;
const MIN_HOP : number = 2;
const STOP_SPEED = 0.6;
const TUMBLE = 0.07;
const STAND_UP_RATE = 0.5;

export class Fling extends Component implements Velocity {
    vx : number = 0;
    vy : number = 0;
    height : number = 0;
    lift : number = 0;
    /** It came down off a hop, or hit a wall. */
    readonly bounced : Signal0 = new Signal0();
    standsUp : boolean = false;
    wallBounce : number = WALL_BOUNCE;
    groundFriction : number = GROUND_FRICTION;

    private pos : Point;
    private material : Material;
    private tiles : SolidTiles;
    private radius : number;
    private readonly wallHit! : FlingHitsWall;

    constructor(pos : Point, material : Material, tiles : SolidTiles, radius : number) {
        super();
        this.pos = pos;
        this.material = material;
        this.tiles = tiles;
        this.radius = radius;
        this.wallHit = new FlingHitsWall(this);
    }

    get isFlying() : boolean {
        return this.height > 0 || Math.hypot(this.vx, this.vy) > STOP_SPEED;
    }

    launch(directionX : number, directionY : number, speed : number, lift : number) : void {
        const length = Math.hypot(directionX, directionY) || 1;
        this.vx = directionX / length * speed;
        this.vy = directionY / length * speed;
        this.lift = lift;
        this.height = Math.max(this.height, 0.01);
    }

    update(dt : number) : void {
        if (!this.isFlying) {
            this.vx = 0;
            this.vy = 0;
            if (this.standsUp && this.material.spin !== 0) {
                const spin = this.material.spin;
                this.material.spin = Math.abs(spin) < 0.05 ? 0 : spin - spin * Math.min(STAND_UP_RATE * dt, 1);
            }
            return;
        }
        slideAgainstWalls(this.pos, this, dt, this.radius, this.tiles, this.wallBounce, this.wallHit);
        this.hop(dt);
        const drag = this.height > 0 ? AIR_DRAG : this.groundFriction;
        const keep = Math.max(1 - drag * dt, 0);
        this.vx *= keep;
        this.vy *= keep;
        this.material.spin += this.vx * TUMBLE * dt;
        this.material.offsetY = -this.height;
    }

    reset() : void {
        this.vx = 0;
        this.vy = 0;
        this.height = 0;
        this.lift = 0;
        this.material.spin = 0;
        this.material.offsetY = 0;
    }

    build(components : ComponentDirectory) : void {
        components.fling = this;
    }

    private hop(dt : number) : void {
        if (this.height <= 0 && this.lift === 0) return;
        this.lift -= GRAVITY * dt;
        this.height += this.lift * dt;
        if (this.height <= 0) {
            this.height = 0;
            this.lift = -this.lift * FLOOR_BOUNCE;
            if (this.lift < MIN_HOP) {
                this.lift = 0;
            } else {
                this.height = 0.01;
                this.bounced.emit();
            }
        }
    }

}

/** A fling's wall bounce, said on its `bounced`. */
class FlingHitsWall extends WallBounce<Point> {
    private readonly fling : Fling;

    constructor(fling : Fling) {
        super();
        this.fling = fling;
    }

    bounced(body : Point) : void {
        this.fling.bounced.emit();
    }
}
