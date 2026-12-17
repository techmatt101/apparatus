import { Component } from '../../sim/core/components/Component';
import { ComponentDirectory } from '../../sim/core/components/ComponentDirectory';
import { Vector } from '../../sim/geometry/Vector';

/** A round body that casts a shadow from every light but a sight light (`casterShadow`, written by `LightFrameBuilder`). */
export class ShadowCaster extends Component {
    pos : Vector;
    radius : number;

    constructor(pos : Vector, radius : number) {
        super();
        this.pos = pos;
        this.radius = radius;
    }

    build(components : ComponentDirectory) : void {
        components.toGameSlot(this);
    }
}
