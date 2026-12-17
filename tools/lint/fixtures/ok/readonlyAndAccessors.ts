// `readonly` fields, getters and setters, static fields and methods, a field declared `x! : T`.
class Box {
    readonly width : f64;
    private wide : f64 = 0;
    static made : i32 = 0;
    static readonly UNIT : f64 = 16;
    late! : Box;

    constructor(width : f64) {
        this.width = width;
        Box.made++;
    }

    get area() : f64 {
        return this.width * this.wide;
    }

    get depth() : f64 {
        return this.wide;
    }

    set depth(value : f64) {
        this.wide = value;
    }

    static unitBox() : Box {
        return new Box(Box.UNIT);
    }
}

export function gettersAndSetters() : f64 {
    const box = new Box(3);
    box.depth = 4;
    return box.area + box.depth;
}

export function staticFieldsAndMethods() : f64 {
    const before = Box.made;
    const box = Box.unitBox();
    return box.width * 100 + (Box.made - before);
}

export function definiteAssignment() : f64 {
    const box = new Box(1);
    box.late = new Box(7);
    return box.late.width;
}
