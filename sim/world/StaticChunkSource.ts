import { ChunkSource } from './ChunkStreamer';
import { ChunkEvent, ChunkEventLog } from '../../contract/world/chunkEvents';
import { ChunkData } from '../../contract/world/chunk';
import { chunkId, chunkKey } from '../../contract/world/constants';
import { Signal } from '../util/Signal';

/** A fixed set of chunks that never streams in or out, e.g. a hand-drawn world. */
export class StaticChunkSource<D extends ChunkData = ChunkData> implements ChunkSource<D> {
    version : number = 0;
    readonly isGenerated : boolean = false;
    readonly events : ChunkEventLog = new ChunkEventLog();
    private chunksValue : Map<i32, D> = new Map<i32, D>();
    /** The same chunks, in the order they were first loaded. */
    private chunkList : D[] = [];
    readonly loaded : Signal<D> = new Signal<D>();
    readonly unloaded : Signal<D> = new Signal<D>();
    /** Never said: these chunks are all there from the start. */
    readonly madeAhead : Signal<D> = new Signal<D>();

    chunkAt(cx : number, cy : number) : D | null {
        const id = chunkId(cx, cy);
        return this.chunksValue.has(id) ? this.chunksValue.get(id)! : null;
    }

    chunks() : readonly D[] {
        return this.chunkList.slice();
    }

    load(data : D) : D {
        const chunk = data;
        chunk.key = chunkKey(data.cx, data.cy);
        chunk.listIndex = this.chunksValue.size;
        const id = chunkId(data.cx, data.cy);
        if (this.chunksValue.has(id)) this.chunkList[this.chunkList.indexOf(this.chunksValue.get(id)!)] = chunk;
        else this.chunkList.push(chunk);
        this.chunksValue.set(id, chunk);
        this.version++;
        this.events.record(ChunkEvent.LOADED, chunk.cx, chunk.cy);
        this.loaded.emit(chunk);
        return chunk;
    }

    unload(cx : number, cy : number) : void {
        const chunk = this.chunkAt(cx, cy);
        if (chunk === null) return;
        this.chunksValue.delete(chunkId(chunk.cx, chunk.cy));
        this.chunkList.splice(this.chunkList.indexOf(chunk), 1);
        this.version++;
        this.events.record(ChunkEvent.UNLOADED, chunk.cx, chunk.cy);
        this.unloaded.emit(chunk);
    }

    changed(cx : number, cy : number) : void {
        if (this.chunksValue.has(chunkId(cx, cy))) this.events.record(ChunkEvent.CHANGED, cx, cy);
    }}
