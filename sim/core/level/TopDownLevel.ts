import { Entity } from '../Entity';
import { Level } from './Level';
import { Systems } from '../Systems';
import { Camera } from '../../view/Camera';
import { ChunkSource } from '../../world/ChunkStreamer';
import { TileMap } from '../../world/TileMap';
import { ChunkData } from '../../../contract/world/chunk';

export class TopDownLevel<D extends ChunkData = ChunkData> extends Level {
    private camera : Camera;
    private chunks : ChunkSource<D>;
    private tileMap : TileMap<D>;


    constructor(chunks : ChunkSource<D>, tileMap : TileMap<D>, camera : Camera, systems : Systems<Entity>) {
        super(systems);
        this.chunks = chunks;
        this.tileMap = tileMap;
        this.camera = camera;
    }

    getChunks() : ChunkSource<D> {
        return this.chunks;
    }

    getTileMap() : TileMap<D> {
        return this.tileMap;
    }

    getCamera() : Camera {
        return this.camera;
    }

    setObjectToFollow(obj : Entity) : void {
        this.camera.setTarget(obj.pos);
    }
}
