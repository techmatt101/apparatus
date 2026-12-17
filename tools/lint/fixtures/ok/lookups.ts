// A method named `in`, a static method returning a downcast, a generic method casting to T,
// parameter properties, and `new Array<bool>(n).fill(false)`.
export enum FeatureId {
    HIDING,
    NAPPING,
    COUNT,
}

abstract class Feature {
    readonly id : FeatureId;

    constructor(id : FeatureId) {
        this.id = id;
    }
}

class World {
    private byId : Array<Feature | null> = [];

    constructor() {
        for (let i = 0; i < FeatureId.COUNT; i++) this.byId.push(null);
    }

    add(feature : Feature) : void {
        this.byId[feature.id] = feature;
    }

    find(id : FeatureId) : Feature | null {
        return this.byId[id];
    }

    lookup<T extends Feature>(id : FeatureId) : T | null {
        const found = this.byId[id];
        if (found === null) return null;
        return found as T;
    }
}

class HidingFeature extends Feature {
    spots : i32 = 3;

    constructor() {
        super(FeatureId.HIDING);
    }

    static in(world : World) : HidingFeature | null {
        const found = world.find(FeatureId.HIDING);
        if (found === null) return null;
        return found as HidingFeature;
    }

    static of(world : World) : HidingFeature | null {
        return world.lookup<HidingFeature>(FeatureId.HIDING);
    }
}

class NappingFeature extends Feature {
    constructor(public naps : i32, private readonly bed : i32) {
        super(FeatureId.NAPPING);
    }

    get bedNumber() : i32 {
        return this.bed;
    }
}

export function staticIn() : i32 {
    const world = new World();
    world.add(new HidingFeature());
    const hiding = HidingFeature.in(world);
    return hiding === null ? -1 : hiding.spots;
}

export function staticInMissing() : i32 {
    const world = new World();
    return HidingFeature.in(world) === null ? 1 : 0;
}

export function genericLookup() : i32 {
    const world = new World();
    world.add(new HidingFeature());
    const hiding = HidingFeature.of(world);
    return hiding === null ? -1 : hiding.spots;
}

export function parameterProperties() : i32 {
    const napping = new NappingFeature(4, 7);
    return napping.naps * 10 + napping.bedNumber;
}

export function boolArrayFill() : i32 {
    const flags = new Array<bool>(5).fill(false);
    flags[3] = true;
    return flags.length * 10 + (flags[3] ? 1 : 0) + (flags[0] ? 100 : 0);
}
