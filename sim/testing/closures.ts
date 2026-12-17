// The engine's roles written as closures, for tests: the game passes a small named class for each.
import { Entity } from '../core/Entity';
import { ThingTest } from '../core/footprint';
import { IVector } from '../../contract/world/IVector';
import { WalkableTiles } from '../world/pathfinding';
import { ClearWalks } from '../../nav/sim/Route';
import { SolidTiles } from '../world/solidTiles';
import { InView, SpotRules, TileBlockers } from '../../nav/sim/SpotFinder';
import { EndCost } from '../../nav/sim/sweepSearch';

/** A tile test as a closure, which `walkableByClosure` takes. */
export type TileTest = (tileX : number, tileY : number) => boolean;

/** A closure as WalkableTiles. */
export function walkableByClosure(isWalkable : TileTest) : WalkableTiles {
    return new ClosureWalkable(isWalkable);
}

class ClosureWalkable implements WalkableTiles {
    private readonly test : TileTest;

    constructor(test : TileTest) {
        this.test = test;
    }

    isWalkable(tileX : number, tileY : number) : boolean {
        const test = this.test;
        return test(tileX, tileY);
    }
}

/** A tile test as a closure, which `solidTilesByClosure` takes. */
export type SolidTileTest = (tileX : number, tileY : number) => boolean;

/** A closure as SolidTiles. */
export function solidTilesByClosure(isSolid : SolidTileTest) : SolidTiles {
    return new ClosureSolidTiles(isSolid);
}

class ClosureSolidTiles implements SolidTiles {
    private readonly isSolid : SolidTileTest;

    constructor(isSolid : SolidTileTest) {
        this.isSolid = isSolid;
    }

    isSolidTile(tileX : number, tileY : number) : boolean {
        const isSolid = this.isSolid;
        return isSolid(tileX, tileY);
    }
}

/** A closure as InView. */
export function inViewByClosure(isInView : (point : IVector) => boolean) : InView {
    return new ClosureInView(isInView);
}

class ClosureInView implements InView {
    private readonly test : (point : IVector) => boolean;

    constructor(test : (point : IVector) => boolean) {
        this.test = test;
    }

    isInView(point : IVector) : boolean {
        const test = this.test;
        return test(point);
    }
}

/** A tile blocker as a closure, which `tileBlockersByClosure` takes. */
export type TileBlocker = (tileX : number, tileY : number) => boolean;

/** A closure as TileBlockers. */
export function tileBlockersByClosure(isBlocked : TileBlocker) : TileBlockers {
    return new ClosureTileBlockers(isBlocked);
}

class ClosureTileBlockers implements TileBlockers {
    private readonly test : TileBlocker;

    constructor(test : TileBlocker) {
        this.test = test;
    }

    isBlocked(tileX : number, tileY : number) : boolean {
        const test = this.test;
        return test(tileX, tileY);
    }
}

/** SpotRules set as closures, each null to keep the default. */
export class ClosureSpotRules extends SpotRules {
    blockedBy : TileBlocker | null = null;
    offLimitsBy : ((point : IVector) => boolean) | null = null;
    preferBy : ((point : IVector) => boolean) | null = null;
    holdOffBy : (() => boolean) | null = null;
    requirePreferredBy : (() => boolean) | null = null;

    isBlocked(tileX : number, tileY : number) : boolean {
        const test = this.blockedBy;
        return test !== null && test(tileX, tileY);
    }

    isOffLimits(point : IVector) : boolean {
        const test = this.offLimitsBy;
        return test !== null && test(point);
    }

    prefers(point : IVector) : boolean {
        const test = this.preferBy;
        return test !== null && test(point);
    }

    holdsOff() : boolean {
        const test = this.holdOffBy;
        return test !== null && test();
    }

    requiresPreferred() : boolean {
        const test = this.requirePreferredBy;
        return test !== null && test();
    }
}

/** A closure as an EndCost. */
export function endCostByClosure(at : (tile : number, heading : number) => number) : EndCost {
    return new ClosureEndCost(at);
}

class ClosureEndCost extends EndCost {
    private readonly cost : (tile : number, heading : number) => number;

    constructor(cost : (tile : number, heading : number) => number) {
        super();
        this.cost = cost;
    }

    at(tile : number, heading : number) : number {
        const cost = this.cost;
        return cost(tile, heading);
    }
}

/** A closure as a ThingTest. */
export function thingTestByClosure(accepts : (thing : Entity) => boolean) : ThingTest {
    return new ClosureThingTest(accepts);
}

class ClosureThingTest implements ThingTest {
    private readonly test : (thing : Entity) => boolean;

    constructor(test : (thing : Entity) => boolean) {
        this.test = test;
    }

    accepts(thing : Entity) : boolean {
        const test = this.test;
        return test(thing);
    }
}

/** A closure as ClearWalks. */
export function clearWalksByClosure(isClear : (from : IVector, x : number, y : number) => boolean) : ClearWalks {
    return new ClosureClearWalks(isClear);
}

class ClosureClearWalks implements ClearWalks {
    private readonly test : (from : IVector, x : number, y : number) => boolean;

    constructor(test : (from : IVector, x : number, y : number) => boolean) {
        this.test = test;
    }

    isClearWalk(from : IVector, x : number, y : number) : boolean {
        const test = this.test;
        return test(from, x, y);
    }
}
