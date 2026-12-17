// fails: asc. Reading `this` (even a field that has an initialiser) in a constructor before every field without one is set: set from locals first, or declare the late field `field! : T`.
class Body {
    held : bool = false;
}

class Status {
    readonly body : Body;

    constructor(body : Body) {
        this.body = body;
    }
}

class World {
    readonly body : Body = new Body();
    readonly status : Status;

    constructor() {
        this.status = new Status(this.body);
    }
}

export function thisBeforeFieldsSet() : bool {
    return new World().status.body.held;
}
