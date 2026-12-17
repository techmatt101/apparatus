import { IAI } from '../ai/IAI';
import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';

export class AI extends Component {

    private ai : IAI;

    constructor(ai : IAI) {
        super();
        this.ai = ai;
    }

    getAI() : IAI {
        return this.ai;
    }

    update(dt : number) : void {
        this.ai.update(dt);
    }

    reset() : void {
        this.ai.reset();
    }

    build(components : ComponentDirectory) : void {
        components.ai = this;
    }
}
