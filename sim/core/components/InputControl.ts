import { Component } from './Component';
import { ComponentDirectory } from './ComponentDirectory';
import { Entity } from '../Entity';
import { InputState } from '../../input/InputState';

export class InputControl extends Component {

    private entity : Entity;
    private input : InputState;

    constructor(entity : Entity, input : InputState) {
        super();
        this.entity = entity;
        this.input = input;
    }

    update(dt : number) : void {
        const movement = this.input.movementCoordinates;
        const ownMovement = this.entity.components.movement;
        if (ownMovement !== null) ownMovement.direction.copy(movement);
        if (movement.x !== 0 || movement.y !== 0) {
            this.entity.pos.direction = Math.atan2(movement.y, movement.x);
        }
    }

    build(components : ComponentDirectory) : void {
        components.controller = this;
    }
}
