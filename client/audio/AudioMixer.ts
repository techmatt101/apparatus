import { Layer, type MusicLayer, type MusicLayerSettings } from './MusicLayer';
import { loopWithin, type MusicLoop } from './musicLoop';
import { StoredFlag } from '../platform/storedFlag';
import { clamp01 } from '../../contract/math/easing';

/** A low-pass this high lets everything through. */
const OPEN_HZ = 20000;
/** A tap or key press like these lets a browser start sound again (iOS only lets it come back after one). */
const WAKE_GESTURES = ['touchend', 'pointerup', 'click', 'keydown'] as const;

/** How a game's sound is mixed: its files, its volumes and how quickly things change. */
export interface MixerSettings {
    /** Every file to fetch, by name. */
    readonly files : readonly string[];
    /**
     * The long tracks, by file name. Decoded, a minute of music takes about 22 MB (over twenty
     * times its MP3), and iOS reloads a page that holds too much, so these are kept as fetched
     * and only decoded while they're wanted; everything else is decoded up front and kept.
     */
    readonly musicFiles : ReadonlySet<string>;
    /** Where to fetch a file from, by its name. */
    readonly urlOf : (file : string) => string;
    /**
     * Sounds heard so often that one recording wears thin: the files of their alternate takes,
     * the sound's own first, by sound. Each play picks one of those that loaded, never the same
     * twice running. A sound with none plays the file of its own name.
     */
    readonly takes : Readonly<Partial<Record<string, readonly string[]>>>;
    /** Where a music track loops; it's kept inside the file, however long that turns out to be. */
    readonly loopOf : (file : string) => MusicLoop;
    /** The main music's track until it's changed. */
    readonly mainTrack : string;
    readonly musicVolume : number;
    readonly effectsVolume : number;
    /** How quickly the main music follows `fadeMusic`. */
    readonly musicFadeSeconds : number;
    /** How long one main track takes to cross-fade into the next. */
    readonly crossFadeSeconds : number;
    /** How far each effect's pitch may stray either way, as a fraction: 0.08 is 4% up or down. */
    readonly pitchWobble : number;
    /** The low-pass that muffles everything: its cutoff when fully muffled, and how quickly it eases there and back. */
    readonly muffle : { readonly shutHz : number; readonly easeSeconds : number };
    /** Where the mute switch is remembered, in localStorage. */
    readonly muteKey : string;
}

type AudioContextConstructor = typeof AudioContext;

function audioContextConstructor() : AudioContextConstructor | null {
    const withWebkit = window as unknown as { AudioContext? : AudioContextConstructor; webkitAudioContext? : AudioContextConstructor };
    return withWebkit.AudioContext ?? withWebkit.webkitAudioContext ?? null;
}

function readMuted(key : string) {
    try {
        return window.localStorage.getItem(key) === StoredFlag.ON;
    } catch {
        return false;
    }
}

function storeMuted(key : string, muted : boolean) {
    try {
        window.localStorage.setItem(key, muted ? StoredFlag.ON : StoredFlag.OFF);
    } catch {
        return;
    }
}

/**
 * A Web Audio mixer: effects played by name, a main music track that cross-fades from one to
 * the next, layers of music over it, a muffle over everything, and a mute switch that's
 * remembered. The audio context is made on the first `unlock` (a tap), and kept going.
 */
export class AudioMixer {
    readonly #settings : MixerSettings;
    #muted : boolean;
    #context : AudioContext | null = null;
    #master : GainNode | null = null;
    #muffle : BiquadFilterNode | null = null;
    /** How muffled everything sounds, 0 (clear) to 1 (as if through a pillow). */
    #muffled = 0;
    #musicBus : GainNode | null = null;
    #effectsBus : GainNode | null = null;
    /** Every track of the game's own music (the main one and the layers) goes through this, to hush them all at once. */
    #allMusic : GainNode | null = null;
    #isMusicHushed = false;
    /** Music made as it plays (a board mini game's own), beside the game's, never hushed with it. */
    #liveBus : GainNode | null = null;
    /** Decoded files by file name: a sound's own, or one of its alternate takes. */
    #buffers = new Map<string, AudioBuffer>();
    #loading = new Map<string, Promise<AudioBuffer | null>>();
    /** The music's files as fetched, by file name: decoded afresh each time a track is wanted again. */
    #encoded = new Map<string, Promise<ArrayBuffer>>();
    /** Which take each sound with alternates played last, so the next is a different one. */
    #lastTakes = new Map<string, string>();
    /** Only for the pitch wobble and picking a take: never the game's own random numbers. */
    readonly #random : () => number;
    /** The main music playing now, with its own volume so it can cross-fade into the next track. */
    #main : { file : string; source : AudioBufferSourceNode; gain : GainNode } | null = null;
    /** Which main track should be playing. */
    #mainTrack : string;
    #wantsMusic = false;
    #musicLevel = 1;
    readonly #layers : Layer[] = [];
    /** Whether sound should be on: from the first tap, except while the page is hidden. */
    #isWanted = false;
    #isListening = false;

    constructor(settings : MixerSettings, random : () => number = Math.random) {
        this.#settings = settings;
        this.#random = random;
        this.#mainTrack = settings.mainTrack;
        this.#muted = readMuted(settings.muteKey);
    }

    get muted() {
        return this.#muted;
    }

    /** Adds a layer of music over the main track, silent until it's turned on. */
    addLayer(settings : MusicLayerSettings) : MusicLayer {
        const layer = new Layer(settings, (changed, seconds) => this.#follow(changed, seconds));
        this.#layers.push(layer);
        if (this.#context !== null && this.#allMusic !== null) {
            this.#buildLayer(this.#context, this.#allMusic, layer);
        }
        return layer;
    }

    unlock() {
        if (this.#context === null) {
            this.#createContext();
        }
        const context = this.#context;
        if (context === null) return;
        this.#isWanted = true;
        this.#wake();
        this.#listenForStops(context);
        const silence = context.createBuffer(1, 1, 22050);
        const source = context.createBufferSource();
        source.buffer = silence;
        source.connect(context.destination);
        source.start(0);
        this.preload();
        this.#loadWanted();
    }

    /** Loads whatever music was asked for before there was a context to decode it with. */
    #loadWanted() {
        if (this.#wantsMusic) void this.#load(this.#mainTrack);
        for (const layer of this.#layers) {
            if (layer.isPlaying) void this.#load(layer.file);
        }
    }

    /** Decodes every effect, ready to play, and fetches the music, ready to decode when it's wanted. */
    preload() {
        const { files, musicFiles } = this.#settings;
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (musicFiles.has(file)) {
                this.#encodedMusic(file).catch(() => undefined);
            } else {
                void this.#load(file);
            }
        }
    }

    /** Plays a sound once, at `volume` (1 is as recorded), with a little wobble in its pitch. */
    play(sound : string, volume = 1) {
        const context = this.#context, bus = this.#effectsBus;
        if (context === null || bus === null || this.#muted) return;
        const buffer = this.#take(sound);
        if (buffer === undefined) return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = 1 + (this.#random() - 0.5) * this.#settings.pitchWobble;
        const gain = context.createGain();
        gain.gain.value = volume;
        source.connect(gain);
        gain.connect(bus);
        source.start(0);
    }

    /**
     * The recording to play for a sound: its own, or for one with alternates a random take among
     * those that loaded, other than the last one played. A take that never loaded is just left out.
     */
    #take(sound : string) : AudioBuffer | undefined {
        const takes = this.#settings.takes[sound];
        if (takes === undefined) return this.#buffers.get(sound);
        const last = this.#lastTakes.get(sound);
        const loaded = takes.filter((file) => this.#buffers.has(file));
        const fresh = loaded.length > 1 ? loaded.filter((file) => file !== last) : loaded;
        if (fresh.length === 0) return undefined;
        const file = fresh[Math.min(Math.floor(this.#random() * fresh.length), fresh.length - 1)];
        this.#lastTakes.set(sound, file);
        return this.#buffers.get(file);
    }

    startMusic() {
        this.#wantsMusic = true;
        void this.#load(this.#mainTrack).then(() => this.#startMusicIfReady());
    }

    /** Cross-fades the main music to another track. Until the new track has loaded (or if it can't be), the old one carries on. */
    setMainTrack(file : string) {
        if (file === this.#mainTrack) return;
        this.#mainTrack = file;
        void this.#load(file).then(() => this.#startMusicIfReady());
        this.#startMusicIfReady();
        this.#releaseMusic();
    }

    /** Fades the main music to `volume` of its own. While a layer that takes over is sounding, it waits until that's gone. */
    fadeMusic(volume : number) {
        this.#musicLevel = volume;
        if (this.#isTakenOver()) return;
        this.#rampTo(this.#musicBus, this.#musicTarget(), this.#settings.musicFadeSeconds);
    }

    /**
     * Starts or stops a layer's track as wanted, and eases its low-pass, its level and the main
     * music's to suit, over `seconds`.
     */
    #follow(layer : Layer, seconds : number) {
        const wasSounding = layer.copy !== null;
        if (layer.isPlaying) {
            void this.#load(layer.file).then(() => this.#startLate(layer));
            this.#startLayerIfReady(layer);
        } else {
            this.#stopLayer(layer);
            this.#releaseMusic();
        }
        const context = this.#context, filter = layer.filter, wall = layer.settings.throughWall;
        if (context !== null && filter !== null && wall !== undefined) {
            filter.frequency.cancelScheduledValues(context.currentTime);
            filter.frequency.setTargetAtTime(layer.isOn ? OPEN_HZ : wall.hz, context.currentTime, wall.filterEaseSeconds);
        }
        if (this.#isHushed(layer)) return;
        this.#duck(layer, seconds);
        // A change of level while it plays (nearer its wall, going in or out). One just started is at its level already.
        if (wasSounding && layer.copy !== null) {
            this.#rampTo(layer.bus, this.#layerTarget(layer), seconds);
        }
    }

    /**
     * A layer's track has loaded after it was asked for: it starts now, and only now does the
     * main music dip under it, so there's no quiet gap while it loads.
     */
    #startLate(layer : Layer) {
        if (!this.#startLayerIfReady(layer) || !layer.isOn || this.#isHushed(layer)) return;
        const { duckSeconds, fadeInSeconds } = layer.settings;
        this.#duck(layer, duckSeconds ?? fadeInSeconds);
    }

    /** Eases the main music, and under a layer that takes over every other layer playing, to where each should be now. */
    #duck(layer : Layer, seconds : number) {
        this.#rampTo(this.#musicBus, this.#musicTarget(), seconds);
        if (layer.settings.takesOver !== true) return;
        for (const other of this.#layers) {
            if (other !== layer && other.copy !== null) this.#rampTo(other.bus, this.#layerTarget(other), seconds);
        }
    }

    /** Whether a layer that takes over is sounding. */
    #isTakenOver() {
        return this.#layers.some((layer) => layer.settings.takesOver === true && layer.isSounding);
    }

    /** Whether another layer that takes over is sounding, silencing this one. */
    #isHushed(layer : Layer) {
        return this.#layers.some((other) => other !== layer && other.settings.takesOver === true && other.isSounding);
    }

    /** How loud the main music should be, given which layers are sounding. */
    #musicTarget() {
        const takingOver = this.#layers.filter((layer) => layer.settings.takesOver === true && layer.isSounding);
        const ducking = takingOver.length > 0 ? takingOver : this.#layers.filter((layer) => layer.isSounding);
        let under = 1;
        for (const layer of ducking) under *= layer.settings.ducksMainTo;
        return this.#settings.musicVolume * this.#musicLevel * under;
    }

    /** How loud a layer should be: in full while it's on, by how near its wall the listener is while it's only heard through it. */
    #layerTarget(layer : Layer) {
        if (this.#isHushed(layer)) return 0;
        const { volume, throughWall } = layer.settings;
        if (layer.isOn) return volume;
        return throughWall === undefined ? 0 : volume * throughWall.volume * layer.nearness;
    }

    /**
     * Starts a layer's track, if it's wanted, loaded and not playing already: looped from the top,
     * fading in from silence on a volume of its own. Returns whether it started one.
     */
    #startLayerIfReady(layer : Layer) : boolean {
        const context = this.#context, bus = layer.bus;
        const buffer = this.#buffers.get(layer.file);
        if (!layer.isPlaying || layer.copy !== null || context === null || bus === null || buffer === undefined) return false;
        const now = context.currentTime;
        const gain = context.createGain();
        // Set outright as well as scheduled, so a stop in this same turn fades from silence, not from full.
        gain.gain.value = 0;
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(1, now + layer.settings.fadeInSeconds);
        gain.connect(bus);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        source.start(0);
        layer.copy = { source, gain };
        const level = this.#layerTarget(layer);
        if (now >= layer.fadingUntil) {
            // Nothing of it can be heard, so its level goes straight to where it should be and the copy's own fade is all there is.
            bus.gain.cancelScheduledValues(now);
            bus.gain.value = level;
            bus.gain.setValueAtTime(level, now);
        } else {
            // The last copy is still going out through it: ease there, so that one doesn't jump.
            this.#rampTo(bus, level, layer.settings.fadeInSeconds);
        }
        return true;
    }

    /** Fades a layer's copy out on its own volume and stops it, so its decoded sound can go. Its level stays where it is. */
    #stopLayer(layer : Layer) {
        const context = this.#context, copy = layer.copy;
        layer.copy = null;
        if (context === null || copy === null) return;
        const end = context.currentTime + layer.settings.fadeOutSeconds;
        this.#rampTo(copy.gain, 0, layer.settings.fadeOutSeconds);
        copy.source.stop(end);
        layer.fadingUntil = end;
    }

    #rampTo(node : GainNode | null, value : number, seconds : number) {
        const context = this.#context;
        if (context === null || node === null) return;
        node.gain.cancelScheduledValues(context.currentTime);
        node.gain.setValueAtTime(node.gain.value, context.currentTime);
        node.gain.linearRampToValueAtTime(value, context.currentTime + seconds);
    }

    /**
     * Hushes all the game's own music (the main track and every layer) while something plays music of
     * its own, fading it out over `seconds`, and brings it back as it was. The tracks play on underneath.
     */
    hushMusic(isHushed : boolean, seconds : number) {
        this.#isMusicHushed = isHushed;
        this.#rampTo(this.#allMusic, isHushed ? 0 : 1, seconds);
    }

    /**
     * Where to play music made as it plays (a board's own), on the page's audio clock: through the
     * mute and the muffle, at `volume` of its own, and not hushed with the game's. Null until the
     * first tap has switched the sound on.
     */
    liveMusicOut() : { readonly context : AudioContext; readonly output : AudioNode } | null {
        const context = this.#context, output = this.#liveBus;
        return context === null || output === null ? null : { context, output };
    }

    /** Muffles every sound (music and effects), 0 (clear) to 1 (as if through a pillow), easing there quickly. */
    setMuffled(amount : number) {
        this.#muffled = clamp01(amount);
        const context = this.#context, muffle = this.#muffle;
        if (context === null || muffle === null) return;
        muffle.frequency.cancelScheduledValues(context.currentTime);
        muffle.frequency.setTargetAtTime(this.#muffleFrequency(), context.currentTime, this.#settings.muffle.easeSeconds);
    }

    /** The low-pass's cutoff for how muffled it is: wide open down to a dull thud, evenly to the ear. */
    #muffleFrequency() {
        return OPEN_HZ * Math.pow(this.#settings.muffle.shutHz / OPEN_HZ, this.#muffled);
    }

    setMuted(muted : boolean) {
        this.#muted = muted;
        storeMuted(this.#settings.muteKey, muted);
        const master = this.#master;
        if (master !== null) {
            master.gain.value = muted ? 0 : 1;
        }
    }

    /** The page is hidden: everything goes quiet until `resume`. */
    suspend() {
        this.#isWanted = false;
        void this.#context?.suspend();
    }

    /** The page is back: sound comes back on, or on the next tap if the browser won't have it yet. */
    resume() {
        this.#isWanted = true;
        this.#wake();
    }

    /** Asks for sound back if it should be on and isn't. iOS often says no until the next tap, so it's asked again then. */
    #wake = () => {
        const context = this.#context;
        // Not just 'suspended': iOS has an 'interrupted' state of its own.
        if (context === null || !this.#isWanted || context.state === 'running' || context.state === 'closed') return;
        const resuming = context.resume() as Promise<void> | undefined;
        resuming?.catch(() => undefined);
    };

    /**
     * iOS stops the sound by itself whenever something else needs it: a call, a notification, Siri,
     * switching apps or locking the phone. It's asked straight back each time, and again with every
     * tap or key press until it comes, so the music never stays off.
     */
    #listenForStops(context : AudioContext) {
        if (this.#isListening) return;
        this.#isListening = true;
        context.addEventListener?.('statechange', this.#wake);
        for (const gesture of WAKE_GESTURES) {
            window.addEventListener(gesture, this.#wake, { capture: true, passive: true });
        }
    }

    #createContext() {
        const Context = audioContextConstructor();
        if (Context === null) return;
        const context = new Context();
        const master = context.createGain();
        master.gain.value = this.#muted ? 0 : 1;
        // Everything goes through a low-pass, wide open unless something's muffled.
        const muffle = context.createBiquadFilter();
        muffle.type = 'lowpass';
        muffle.frequency.value = this.#muffleFrequency();
        master.connect(muffle);
        muffle.connect(context.destination);
        this.#muffle = muffle;
        const allMusic = context.createGain();
        allMusic.gain.value = this.#isMusicHushed ? 0 : 1;
        allMusic.connect(master);
        const musicBus = context.createGain();
        musicBus.gain.value = this.#settings.musicVolume;
        musicBus.connect(allMusic);
        const effectsBus = context.createGain();
        effectsBus.gain.value = this.#settings.effectsVolume;
        effectsBus.connect(master);
        const liveBus = context.createGain();
        liveBus.gain.value = this.#settings.musicVolume;
        liveBus.connect(master);
        this.#context = context;
        this.#master = master;
        this.#allMusic = allMusic;
        this.#musicBus = musicBus;
        this.#effectsBus = effectsBus;
        this.#liveBus = liveBus;
        for (const layer of this.#layers) {
            this.#buildLayer(context, allMusic, layer);
        }
    }

    /** A layer's own volume, silent to begin with, and for one heard through a wall its own low-pass after it; into all the game's music. */
    #buildLayer(context : AudioContext, master : GainNode, layer : Layer) {
        const bus = context.createGain();
        bus.gain.value = 0;
        const wall = layer.settings.throughWall;
        if (wall === undefined) {
            bus.connect(master);
        } else {
            const filter = context.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = layer.isOn ? OPEN_HZ : wall.hz;
            bus.connect(filter);
            filter.connect(master);
            layer.filter = filter;
        }
        layer.bus = bus;
    }

    #startMusicIfReady() {
        const context = this.#context, bus = this.#musicBus;
        const wanted = this.#mainTrack;
        const buffer = this.#buffers.get(wanted);
        if (!this.#wantsMusic || this.#main?.file === wanted || context === null || bus === null || buffer === undefined) return;
        const gain = context.createGain();
        gain.connect(bus);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const loop = loopWithin(this.#settings.loopOf(wanted), buffer.duration);
        source.loopStart = loop.start;
        source.loopEnd = loop.end;
        source.connect(gain);
        // Always from the very top, intro and all: the loop points take it from there, sample-accurately.
        // (Suspending, muting and fading never stop a track, so it carries on from where it was.)
        source.start(0, 0);
        const old = this.#main;
        if (old === null) {
            gain.gain.value = 1;
        } else {
            const now = context.currentTime, end = now + this.#settings.crossFadeSeconds;
            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(1, end);
            old.gain.gain.cancelScheduledValues(now);
            old.gain.gain.setValueAtTime(old.gain.gain.value, now);
            old.gain.gain.linearRampToValueAtTime(0, end);
            old.source.stop(end);
        }
        this.#main = { file: wanted, source, gain };
    }

    /** Whether a music track is wanted now: the main track, and any layer's that's playing. */
    #isMusicWanted(file : string) {
        return file === this.#mainTrack || this.#layers.some((layer) => layer.file === file && layer.isPlaying);
    }

    /**
     * Lets go of decoded music nothing wants now, to be decoded again from its file if it's wanted
     * later. A track still fading out holds on to its own sound until it stops.
     */
    #releaseMusic() {
        for (const file of this.#buffers.keys()) {
            if (!this.#settings.musicFiles.has(file) || this.#isMusicWanted(file)) continue;
            this.#buffers.delete(file);
            this.#loading.delete(file);
        }
    }

    /** A music file as fetched, fetched once and kept. */
    #encodedMusic(file : string) : Promise<ArrayBuffer> {
        const existing = this.#encoded.get(file);
        if (existing !== undefined) return existing;
        const fetching = this.#fetch(file);
        // A failed fetch is tried again the next time the track is wanted.
        fetching.catch(() => this.#encoded.delete(file));
        this.#encoded.set(file, fetching);
        return fetching;
    }

    /** Fetches and decodes a file by name. One that's missing or won't decode only warns: that sound (or take) just never plays. */
    #load(file : string) : Promise<AudioBuffer | null> {
        const existing = this.#loading.get(file);
        if (existing !== undefined) return existing;
        const context = this.#context;
        if (context === null) return Promise.resolve(null);
        // Decoding takes over the bytes it's given, so music decodes a copy and keeps what was fetched.
        // oxlint-disable-next-line unicorn/prefer-spread -- a copy of an ArrayBuffer, which spread can't make
        const data = this.#settings.musicFiles.has(file) ? this.#encodedMusic(file).then((bytes) => bytes.slice(0)) : this.#fetch(file);
        const loading = data
            .then((bytes) => decode(context, bytes))
            .then((buffer) => {
                this.#buffers.set(file, buffer);
                if (file === this.#mainTrack) {
                    this.#startMusicIfReady();
                } else {
                    for (const layer of this.#layers) {
                        if (layer.file === file) this.#startLate(layer);
                    }
                }
                // Music that's stopped being wanted while it decoded goes straight away.
                this.#releaseMusic();
                return buffer;
            })
            .catch((error : unknown) => {
                console.warn(`Could not load sound ${file}`, error);
                this.#loading.delete(file);
                return null;
            });
        this.#loading.set(file, loading);
        return loading;
    }

    #fetch(file : string) : Promise<ArrayBuffer> {
        return fetch(this.#settings.urlOf(file)).then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.arrayBuffer();
        });
    }
}

function decode(context : AudioContext, data : ArrayBuffer) : Promise<AudioBuffer> {
    return new Promise((resolve, reject) => {
        const result = context.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
        result?.catch(reject);
    });
}
