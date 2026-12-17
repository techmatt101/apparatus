import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { Point } from '../../geometry/Point';
import { Vector } from '../../geometry/Vector';

export class Movement extends Component {
    speed : number;
    /** Scales the speed on top of whatever sets it, e.g. 0.5 to totter along at half pace. */
    speedFactor : number = 1;
    friction : number;
    /** How hard it is to shove. When two moving things bump, the lighter one gets pushed further. */
    mass : number = 1;
    direction : Vector  = new Vector(0, 0);
    stepStart : Vector = new Vector(0, 0);
    /**
     * Whether any push at all is full speed (half a stick moves as fast as a whole one): the direction is taken at
     * length 1 (none stays still) and left as it was set, for whoever sets it once and lets it be. Off, a direction
     * shorter than 1 moves slower, and the step is left in `direction`.
     */
    normalises : boolean = false;

    private pos : Point;
    private step : Vector = new Vector(0, 0);

    constructor(pos : Point, speed : number = 5, friction : number = 0) {
        super();
        this.pos = pos;
        this.stepStart.copy(pos);
        this.speed = speed;
        this.friction = friction;
    }

    update(dt : number) : void {
        this.stepStart.copy(this.pos);
        if (this.normalises) {
            this.moveFullSpeed(dt);
            return;
        }
        const length = this.direction.len();
        if (length > 1) {
            this.direction.scale(1 / length);
        }
        const speed = this.speed * this.speedFactor;
        this.direction.scale(speed * dt);
        this.pos.add(this.direction);
        if (this.friction < 1) {
            this.pos.trajectFromDirection((speed - speed * this.friction) * dt);
        }
    }

    private moveFullSpeed(dt : number) : void {
        const speed = this.speed * this.speedFactor;
        this.step.copy(this.direction);
        this.pos.add(this.step.normalize().scale(speed * dt));
        if (this.friction < 1) {
            this.pos.trajectFromDirection((speed - speed * this.friction) * dt);
        }
    }

    reset() : void {
        this.direction.reset();
        this.clearPath();
    }

    clearPath() : void {
        this.stepStart.copy(this.pos);
    }

    build(components : ComponentDirectory) : void {
        components.movement = this;
    }
}
