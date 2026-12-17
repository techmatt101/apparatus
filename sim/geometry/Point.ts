import { IPoint } from './IPoint';
import { IVector } from '../../contract/world/IVector';
import { Vector } from './Vector';

export class Point extends Vector {
    direction : number;

    constructor(x : number, y : number, direction : number) {
        super(x, y);
        this.direction = direction;
    }

    trajectFromDirection(speed : number) : void {
        return this.traject(speed, this.direction);
    }

    rotateDirection(other : IVector) : Point {
        this.direction = Math.atan2(other.y - this.y, other.x - this.x);

        return this;
    }

    copyPoint(other : IPoint) : Point {
        this.x = other.x;
        this.y = other.y;
        this.direction = other.direction;

        return this;
    }

    rotate(other : IVector) : Point {
        const x = this.x - other.x,
            y = this.y - other.y,
            cos = Math.cos(this.direction),
            sin = Math.sin(this.direction);
        this.x = x * cos - y * sin + other.x;
        this.y = x * sin + y * cos + other.y;

        return this;
    }

    copyVector(other : IVector) : Point {
        this.x = other.x;
        this.y = other.y;

        return this;
    }

    reset() : void {
        this.x = 0;
        this.y = 0;
        this.direction = 0;
    }
}
