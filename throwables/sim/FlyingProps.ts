import { Material } from '../../sim/core/components/Material';
import { Entity } from '../../sim/core/Entity';
import { ZIndexLayer } from '../../sim/core/level/ZIndexLayer';
import { Level } from '../../sim/core/level/Level';
import { Box } from '../../sim/geometry/Box';
import { IVector } from '../../contract/world/IVector';
import { Point } from '../../sim/geometry/Point';
import { Pool, PoolFactory } from '../../sim/util/Pool';
import { slideAgainstWalls, SolidTiles, Velocity, WallBounce } from '../../sim/world/solidTiles';

export const FLIGHT_SPEED : number = 70;
export const MIN_FLIGHT_TIME : number = 2;
/** How much of its speed something keeps when it bounces off a wall. */
export const WALL_BOUNCE = 0.45;
/** How close to a wall the middle of a thrown thing can get. */
const BODY_RADIUS : number = 8;
/** Each hop off the floor after landing is this much shorter, lower and slower than the one before. */
const HOP_TIME = 0.4;
const HOP_HEIGHT = 0.3;
const HOP_SPEED = 0.15;

/** How long a throw of this distance spends in the air, in game time. */
export function flightTime(distance : number, speed : number = FLIGHT_SPEED, minTime : number = MIN_FLIGHT_TIME) : number {
    return minTime + distance / speed;
}

/**
 * A throw: where it's aimed, how it flies, and what happens on the way and as it lands. A small class
 * beside the thrower extends it, with what its `landed` needs.
 */
export abstract class PropFlight {
    /** Where it's aimed. A target that moves (someone running) is followed, until it bounces off a wall. */
    readonly target : IVector;
    /** How high it arcs on the way. */
    readonly arc : number;
    /** How high off the floor it ends up (on a shelf, say). */
    readonly landingLift : number;
    /** Turns it tumbles through in the air. */
    readonly turns : number;
    /** How many times it hops off the floor before it settles. */
    hops : number = 0;
    /** Flies straight through walls, for short hops right up against one (onto a shelf). */
    ignoresWalls : boolean = false;
    speed : number = FLIGHT_SPEED;
    minTime : number = MIN_FLIGHT_TIME;

    constructor(target : IVector, arc : number, landingLift : number, turns : number) {
        this.target = target;
        this.arc = arc;
        this.landingLift = landingLift;
        this.turns = turns;
    }

    /** It bounced off a wall here. */
    bounced(x : number, y : number) : void {}

    /** It's come down on the floor, maybe to hop again. Return true to stop it there (it hit something). */
    touchedDown(x : number, y : number) : boolean {
        return false;
    }

    /** It's landed here, for good. */
    abstract landed(x : number, y : number) : void;
}

class Flight implements Velocity {
    prop! : Entity;
    plan! : PropFlight;
    x! : number;
    y! : number;
    vx! : number;
    vy! : number;
    time! : number;
    duration! : number;
    arc! : number;
    turns! : number;
    isHoming! : boolean;
    hopsLeft! : number;
}

/** A throw that hits a wall stops homing in, and its plan hears of it where it hit. */
class FlightHitsWall extends WallBounce<Flight> {
    bounced(flight : Flight) : void {
        flight.isHoming = false;
        flight.plan.bounced(flight.x, flight.y);
    }
}

/** The `type` of every flying prop's entity. */
export const FLYING_PROP_TYPE = 'FlyingProp';

function spawnFlyingProp() : Entity {
    const prop = new Entity(FLYING_PROP_TYPE, new Point(0, 0, 0), new Box(36, 36));
    const material = prop.addComponent(new Material());
    material.shadowRadius = 8;
    material.zIndex = ZIndexLayer.FOREGROUND + 1;
    prop.build();
    return prop;
}

/**
 * Things thrown, in the air: lobbed at a target, popped onto a shelf, tossed to the floor.
 * They arc through the air, bounce off any wall they meet, and can hop along the floor a little
 * before they settle.
 */
export class FlyingProps {
    private pool : Pool<Entity>;
    private tiles : SolidTiles;
    private flights : Flight[] = [];
    private readonly wallHit : FlightHitsWall = new FlightHitsWall();

    /** Props fly in `level`, bouncing off the walls of `tiles` (its tile map). */
    constructor(level : Level, tiles : SolidTiles) {
        this.tiles = tiles;
        this.pool = new Pool<Entity>(new FlyingPropMaker(level));
    }

    get count() : number {
        return this.flights.length;
    }

    /** Throws something wearing this sprite (a sprite reference) from here, as the plan says. */
    launch(sprite : number, from : IVector, plan : PropFlight) : void {
        const prop = this.pool.acquire();
        prop.pos.set(from.x, from.y);
        prop.components.material!.setSprite(sprite);
        const dx = plan.target.x - from.x, dy = plan.target.y - from.y;
        const duration = flightTime(Math.hypot(dx, dy), plan.speed, plan.minTime);
        this.flights.push({
            prop, plan, x: from.x, y: from.y, vx: dx / duration, vy: dy / duration, time: 0, duration,
            arc: plan.arc, turns: plan.turns, isHoming: true, hopsLeft: plan.landingLift > 0 ? 0 : plan.hops,
        });
    }

    update(dt : number) : void {
        const flights = this.flights;
        for (let i = flights.length - 1; i >= 0; i--) {
            const flight = flights[i];
            const step = Math.min(dt, flight.duration - flight.time);
            if (flight.isHoming && step > 0) {
                const remaining = flight.duration - flight.time;
                flight.vx = (flight.plan.target.x - flight.x) / remaining;
                flight.vy = (flight.plan.target.y - flight.y) / remaining;
            }
            this.move(flight, step);
            flight.time += step;
            const progress = flight.time / flight.duration;
            const lift = flight.isHoming || flight.hopsLeft === 0 ? flight.plan.landingLift : 0;
            const material = flight.prop.components.material!;
            flight.prop.pos.set(flight.x, flight.y);
            material.raise = -Math.sin(progress * Math.PI) * flight.arc - progress * lift;
            material.spin = progress * flight.turns * Math.PI * 2;
            if (progress < 1) continue;
            const isStopped = flight.plan.touchedDown(flight.x, flight.y);
            if (flight.hopsLeft > 0 && !isStopped) {
                this.hop(flight);
                continue;
            }
            flights.splice(i, 1);
            material.raise = 0;
            material.spin = 0;
            flight.prop.release();
            flight.plan.landed(flight.x, flight.y);
        }
    }

    /** Moves it along, bouncing off walls one axis at a time so it slides round corners. */
    private move(flight : Flight, step : number) : void {
        if (!flight.plan.ignoresWalls) {
            slideAgainstWalls(flight, flight, step, BODY_RADIUS, this.tiles, WALL_BOUNCE, this.wallHit);
            return;
        }
        flight.x += flight.vx * step;
        flight.y += flight.vy * step;
    }

    /** Lands, and bounces up off the floor for a shorter, lower hop. */
    private hop(flight : Flight) : void {
        flight.hopsLeft--;
        flight.isHoming = false;
        flight.time = 0;
        flight.duration *= HOP_TIME;
        flight.arc *= HOP_HEIGHT;
        flight.turns *= HOP_HEIGHT;
        flight.vx *= HOP_SPEED / HOP_TIME;
        flight.vy *= HOP_SPEED / HOP_TIME;
    }
}

/** Makes the pooled props that fly, each put in the level. */
class FlyingPropMaker extends PoolFactory<Entity> {
    private readonly level : Level;

    constructor(level : Level) {
        super();
        this.level = level;
    }

    create() : Entity {
        const prop = spawnFlyingProp();
        this.level.addEntity(prop);
        return prop;
    }
}
