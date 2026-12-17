import { Collision, CollisionShape } from '../components/Collision';
import { Entity, isOn } from '../Entity';
import { ISystem } from './ISystem';
import { Box } from '../../geometry/Box';
import { NO_HIT } from '../../geometry/overlap';
import { Vector } from '../../geometry/Vector';
import { HashVisitor, SpatialHash } from '../../geometry/SpatialHash';
import { TILE_SIZE } from '../../../contract/world/constants';
import { SolidTiles } from '../../world/solidTiles';
import { castRay } from '../../world/raycast';

const SPATIAL_CELL_SIZE : number = 96;

export class CollisionSystem implements ISystem<Entity> {
    pairsTested : number = 0;

    private entities : Entity[] = [];
    /** This frame's active bodies and projectiles, counted rather than emptied so the arrays keep their storage. */
    private bodies : Entity[] = [];
    private bodyCount : number = 0;
    private projectiles : Entity[] = [];
    private projectileCount : number = 0;
    private order : Map<Entity, number> = new Map<Entity, number>();
    private tileMap : SolidTiles | null;
    private hash : SpatialHash<Entity> = new SpatialHash<Entity>(SPATIAL_CELL_SIZE);
    private tileBox : Box = new Box(TILE_SIZE, TILE_SIZE);
    private push : Vector = new Vector(0, 0);

    private pairEntity : Entity | null = null;
    private pairOrder : number = 0;

    private sweepCollision : Collision | null = null;
    private sweepFrom : Vector = new Vector(0, 0);
    private sweepTo : Vector = new Vector(0, 0);
    private sweepFraction : number = NO_HIT;
    private sweepTarget : Entity | null = null;

    private readonly pairCandidates! : PairCandidates;
    private readonly sweepCandidates! : SweepCandidates;

    constructor(tileMap : SolidTiles | null = null) {
        this.tileMap = tileMap;
        this.pairCandidates = new PairCandidates(this);
        this.sweepCandidates = new SweepCandidates(this);
    }

    private forgetTouching() : void {
        const entities = this.entities;
        for (let i = 0; i < entities.length; i++) {
            const collision = entities[i].components.collision;
            if (collision !== null) collision.isTouching = false;
        }
    }

    add(entity : Entity) : void {
        if (entity.components.collision !== null) {
            this.order.set(entity, this.entities.length);
            this.entities.push(entity);
        }
    }

    update(dt : number) : void {
        this.pairsTested = 0;
        this.forgetTouching();
        this.sortActiveEntities();

        const bodies = this.bodies, bodyCount = this.bodyCount;
        for (let i = 0; i < bodyCount; i++) {
            if (isOn(bodies[i], bodies[i].components.collision)) {
                this.collideWithNearbyBodies(bodies[i]);
            }
        }

        const tileMap = this.tileMap;
        if (tileMap !== null) {
            for (let i = 0; i < bodyCount; i++) {
                if (isOn(bodies[i], bodies[i].components.movement)) {
                    this.collideWithTiles(bodies[i], tileMap);
                }
            }
        }

        const projectiles = this.projectiles, projectileCount = this.projectileCount;
        for (let i = 0; i < projectileCount; i++) {
            if (isOn(projectiles[i], projectiles[i].components.collision)) {
                this.sweepProjectile(projectiles[i], tileMap);
            }
        }
    }

    private sortActiveEntities() : void {
        this.hash.clear();
        const entities = this.entities;
        const bodies = this.bodies;
        const projectiles = this.projectiles;
        let bodyCount : i32 = 0, projectileCount : i32 = 0;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            if (!isOn(entity, entity.components.collision)) continue;
            const collision = entity.components.collision!;
            if (collision.shape === CollisionShape.POINT) {
                projectiles[projectileCount++] = entity;
                continue;
            }
            bodies[bodyCount++] = entity;
            this.hash.insertBounds(entity, collision);
        }
        this.bodyCount = bodyCount;
        this.projectileCount = projectileCount;
    }

    private collideWithNearbyBodies(entity : Entity) : void {
        this.pairEntity = entity;
        this.pairOrder = this.order.get(entity)!;
        this.hash.queryBounds(entity.components.collision!, this.pairCandidates);
        this.pairEntity = null;
    }

    /** Separates the entity being collided from another body near it, if they touch (by way of PairCandidates). */
    visitPairCandidate(other : Entity) : void {
        const entity = this.pairEntity;
        if (entity === null || this.order.get(other)! <= this.pairOrder) return;
        if (!isOn(entity, entity.components.collision) || !isOn(other, other.components.collision)) return;
        const collision = entity.components.collision!;
        const otherCollision = other.components.collision!;
        if (!collision.canCollideWith(otherCollision)) return;
        this.pairsTested++;
        const push = this.push;
        if (!collision.separationFrom(otherCollision, push)) return;

        collision.setAsCollided();
        otherCollision.setAsCollided();
        collision.testBehaviours(otherCollision);
        if (collision.isTrigger || otherCollision.isTrigger) return;

        const entityMoves = isOn(entity, entity.components.movement);
        const otherMoves = isOn(other, other.components.movement);
        if (entityMoves && otherMoves) {
            const entityMass = entity.components.movement!.mass, otherMass = other.components.movement!.mass;
            const entityShare = otherMass / (entityMass + otherMass);
            entity.pos.x += push.x * entityShare;
            entity.pos.y += push.y * entityShare;
            other.pos.x -= push.x * (1 - entityShare);
            other.pos.y -= push.y * (1 - entityShare);
        } else if (entityMoves) {
            entity.pos.add(push);
        } else if (otherMoves) {
            other.pos.sub(push);
        }
    }

    private collideWithTiles(entity : Entity, tileMap : SolidTiles) : void {
        const collision = entity.components.collision!;
        const pos = collision.pos;
        const firstTileX = Math.floor((pos.x - collision.halfWidth) / TILE_SIZE);
        const lastTileX = Math.floor((pos.x + collision.halfWidth) / TILE_SIZE);
        const firstTileY = Math.floor((pos.y - collision.halfHeight) / TILE_SIZE);
        const lastTileY = Math.floor((pos.y + collision.halfHeight) / TILE_SIZE);

        for (let tileY = firstTileY; tileY <= lastTileY; tileY++) {
            for (let tileX = firstTileX; tileX <= lastTileX; tileX++) {
                if (!tileMap.isSolidTile(tileX, tileY)) continue;
                this.tileBox.pos.set((tileX + 0.5) * TILE_SIZE, (tileY + 0.5) * TILE_SIZE);
                if (collision.separationFromBox(this.tileBox, this.push)) {
                    entity.pos.add(this.push);
                    collision.setAsCollided();
                }
            }
        }
    }

    private sweepProjectile(projectile : Entity, tileMap : SolidTiles | null) : void {
        const collision = projectile.components.collision!;
        const movement = projectile.components.movement;
        const from = this.sweepFrom.copy(movement === null ? projectile.pos : movement.stepStart);
        const to = this.sweepTo.copy(projectile.pos);

        this.sweepCollision = collision;
        this.sweepFraction = NO_HIT;
        this.sweepTarget = null;
        this.hash.query(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x), Math.max(from.y, to.y), this.sweepCandidates);
        this.sweepCollision = null;

        const wallFraction = tileMap === null ? NO_HIT : wallEntryAlong(tileMap, from, to);
        const target = this.sweepTarget as Entity | null;
        if (target !== null && this.sweepFraction <= wallFraction) {
            this.placeAlongSweep(projectile, this.sweepFraction);
            const targetCollision = target.components.collision!;
            collision.setAsCollided();
            targetCollision.setAsCollided();
            collision.testBehaviours(targetCollision);
        } else if (wallFraction !== NO_HIT) {
            this.placeAlongSweep(projectile, wallFraction);
            collision.setAsCollided();
        }
    }

    /** Notes another body if the projectile being swept would hit it first (by way of SweepCandidates). */
    visitSweepCandidate(other : Entity) : void {
        const collision = this.sweepCollision;
        if (collision === null || !isOn(other, other.components.collision)) return;
        const otherCollision = other.components.collision!;
        if (!collision.canCollideWith(otherCollision)) return;
        this.pairsTested++;
        const fraction = otherCollision.entryAlong(this.sweepFrom, this.sweepTo);
        if (fraction < this.sweepFraction) {
            this.sweepFraction = fraction;
            this.sweepTarget = other;
        }
    }

    private placeAlongSweep(projectile : Entity, fraction : number) : void {
        const from = this.sweepFrom, to = this.sweepTo;
        projectile.pos.x = from.x + (to.x - from.x) * fraction;
        projectile.pos.y = from.y + (to.y - from.y) * fraction;
    }
}

function wallEntryAlong(tileMap : SolidTiles, from : Vector, to : Vector) : number {
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) {
        return tileMap.isSolidTile(Math.floor(from.x / TILE_SIZE), Math.floor(from.y / TILE_SIZE)) ? 0 : NO_HIT;
    }
    const distance = castRay(tileMap, from.x, from.y, dx / length, dy / length, length);
    return distance < length ? distance / length : NO_HIT;
}

/** What a body finds near it in the spatial hash, for the collision system to separate. */
class PairCandidates extends HashVisitor<Entity> {
    private readonly system : CollisionSystem;

    constructor(system : CollisionSystem) {
        super();
        this.system = system;
    }

    visit(other : Entity) : void {
        this.system.visitPairCandidate(other);
    }
}

/** What a projectile's sweep finds in the spatial hash, for the collision system to pick the first it hits. */
class SweepCandidates extends HashVisitor<Entity> {
    private readonly system : CollisionSystem;

    constructor(system : CollisionSystem) {
        super();
        this.system = system;
    }

    visit(other : Entity) : void {
        this.system.visitSweepCandidate(other);
    }
}
