import { IAI } from '../ai/IAI';
import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { DebugShapeList } from '../../../contract/frame/DebugShapeList';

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

    /** What its mind shows in the debug view (`IAI.drawDebug`). */
    drawDebug(debug : DebugShapeList) : void {
        this.ai.drawDebug(debug);
    }

    build(components : ComponentDirectory) : void {
        components.ai = this;
    }
}
