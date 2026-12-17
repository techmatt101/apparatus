import { Vector } from './Vector';

export class Box {
    constructor(public width : number,
                public height : number,
                public pos : Vector = new Vector(0, 0)) {
    }

    get left() : number {
        return this.pos.x - this.width / 2;
    }

    get right() : number {
        return this.pos.x + this.width / 2;
    }

    get top() : number {
        return this.pos.y - this.height / 2;
    }

    get bottom() : number {
        return this.pos.y + this.height / 2;
    }
}
