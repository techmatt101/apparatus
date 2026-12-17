import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioMixer, type MixerSettings } from './AudioMixer';
import type { MusicLayerSettings } from './MusicLayer';
import { loopWithin } from './musicLoop';
import { FakeAudioContext, installFakeWebAudio, type FakeGain, type FakeWebAudio } from './testing/fakeWebAudio';

const SETTINGS : MixerSettings = {
    files: ['tick', 'knock', 'knock-2', 'knock-3', 'theme', 'theme-2', 'over', 'over-all'],
    musicFiles: new Set(['theme', 'theme-2', 'over', 'over-all']),
    urlOf: (file) => `sounds/${file}.ogg`,
    takes: { knock: ['knock', 'knock-2', 'knock-3'] },
    loopOf: (file) => (file === 'theme-2' ? { start: 10, end: 50 } : { start: 0, end: 30 }),
    mainTrack: 'theme',
    musicVolume: 0.4,
    effectsVolume: 0.8,
    musicFadeSeconds: 1.5,
    crossFadeSeconds: 3,
    pitchWobble: 0.1,
    muffle: { shutHz: 300, easeSeconds: 0.2 },
    muteKey: 'test-muted',
};

/** A layer that dips the main music and can be heard through a wall. */
const OVER : MusicLayerSettings = {
    file: 'over',
    volume: 0.5,
    ducksMainTo: 0.1,
    fadeInSeconds: 1,
    fadeOutSeconds: 1.25,
    throughWall: { volume: 0.5, hz: 400, followSeconds: 0.4, filterEaseSeconds: 0.2 },
};

/** A layer that takes over from everything while it sounds. */
const OVER_ALL : MusicLayerSettings = {
    file: 'over-all',
    volume: 0.6,
    ducksMainTo: 0.05,
    duckSeconds: 1.5,
    fadeInSeconds: 2,
    fadeOutSeconds: 3,
    takesOver: true,
};

let audio : FakeWebAudio;

beforeEach(() => {
    audio = installFakeWebAudio();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** A steady, repeatable spread of numbers in [0, 1), counting how many it's given. */
function seeded(seed = 1) {
    let state = seed;
    const random = () => {
        random.calls++;
        state = (state * 16807) % 2147483647;
        return (state - 1) / 2147483646;
    };
    random.calls = 0;
    return random;
}

async function unlocked(random : () => number = seeded()) {
    const mixer = new AudioMixer(SETTINGS, random);
    const over = mixer.addLayer(OVER);
    const overAll = mixer.addLayer(OVER_ALL);
    mixer.unlock();
    await audio.settle();
    return { mixer, over, overAll, context: FakeAudioContext.last! };
}

/** The mixer with its main music playing. */
async function playing() {
    const made = await unlocked();
    made.mixer.startMusic();
    await audio.settle();
    const mainBus = made.context.busOf(made.context.sourcesOf('theme')[0]);
    return { ...made, mainBus };
}

/** Where a ramp ends, in seconds from now. */
const after = (context : FakeAudioContext, seconds : number) => context.currentTime + seconds;

describe('AudioMixer\'s alternate takes', () => {
    function playMany(mixer : AudioMixer, context : FakeAudioContext, sound : string, times = 30) {
        const before = context.sources.length;
        for (let i = 0; i < times; i++) mixer.play(sound);
        return context.sources.slice(before).map((source) => source.file);
    }

    const neverTwiceRunning = (takes : (string | undefined)[]) => takes.every((take, i) => i === 0 || take !== takes[i - 1]);

    it('picks among a sound\'s takes, never the same twice running, with one random number for the take and one for the pitch', async () => {
        const random = seeded();
        const { mixer, context } = await unlocked(random);
        const before = random.calls;
        const takes = playMany(mixer, context, 'knock');
        expect(new Set(takes)).toEqual(new Set(['knock', 'knock-2', 'knock-3']));
        expect(neverTwiceRunning(takes)).toBe(true);
        expect(random.calls - before).toBe(60);
        const rates = context.sources.slice(-30).map((source) => source.playbackRate.value);
        expect(rates.every((rate) => Math.abs(rate - 1) <= 0.05)).toBe(true);
    });

    it('plays a sound with no takes from the file of its own name, with one random number for the pitch', async () => {
        const random = seeded();
        const { mixer, context } = await unlocked(random);
        const before = random.calls;
        expect(playMany(mixer, context, 'tick', 3)).toEqual(['tick', 'tick', 'tick']);
        expect(random.calls - before).toBe(3);
    });

    it('still changes take each time when the random numbers never change', async () => {
        const { mixer, context } = await unlocked(() => 0);
        expect(playMany(mixer, context, 'knock', 6)).toEqual(['knock', 'knock-2', 'knock', 'knock-2', 'knock', 'knock-2']);
    });

    it('leaves out a take that never loaded', async () => {
        audio.missing.add('knock-2');
        const { mixer, context } = await unlocked();
        expect(new Set(playMany(mixer, context, 'knock'))).toEqual(new Set(['knock', 'knock-3']));
        expect(console.warn).toHaveBeenCalledWith('Could not load sound knock-2', expect.any(Error));
    });

    it('plays at the volume asked for, through the effects', async () => {
        const { mixer, context } = await unlocked();
        mixer.play('tick', 1.5);
        const [played] = context.sourcesOf('tick');
        expect(context.envelopeOf(played).gain.value).toBe(1.5);
        expect(context.busOf(played).gain.value).toBe(0.8);
    });

    it('draws no random number and plays nothing before it is unlocked, or while muted', async () => {
        const random = seeded();
        const mixer = new AudioMixer(SETTINGS, random);
        mixer.play('knock');
        expect(random.calls).toBe(0);
        mixer.unlock();
        await audio.settle();
        mixer.setMuted(true);
        const made = FakeAudioContext.last!.sources.length;
        mixer.play('knock');
        expect(random.calls).toBe(0);
        expect(FakeAudioContext.last!.sources.length).toBe(made);
    });
});

describe('AudioMixer\'s music', () => {
    it('fetches music up front but decodes only the track that plays, looped where it says, kept inside the file', async () => {
        const { context } = await playing();
        for (const file of SETTINGS.musicFiles) expect(audio.fetched).toContain(file);
        expect(context.decoded.filter((file) => SETTINGS.musicFiles.has(file))).toEqual(['theme']);
        expect(context.sourcesOf('theme')[0]).toMatchObject({ loop: true, loopStart: 0, loopEnd: 30, started: [0, 0] });
        expect(loopWithin({ start: 10, end: 50 }, 40)).toEqual({ start: 10, end: 40 });
        expect(loopWithin({ start: 10, end: 50 }, 8)).toEqual({ start: 0, end: 8 });
    });

    it('cross-fades into another track, and lets the old one go', async () => {
        const { mixer, context } = await playing();
        mixer.setMainTrack('theme-2');
        await audio.settle();
        const [next] = context.sourcesOf('theme-2');
        expect(next).toMatchObject({ loopStart: 10, loopEnd: 50 });
        expect(context.envelopeOf(next).gain.lastRamp).toEqual({ value: 1, time: after(context, 3) });
        expect(context.sourcesOf('theme')[0].stoppedAt).toBe(after(context, 3));
        mixer.setMainTrack('theme');
        await audio.settle();
        expect(context.decoded.filter((file) => file === 'theme')).toHaveLength(2);
    });

    it('fades the main music to the volume asked for', async () => {
        const { mixer, mainBus, context } = await playing();
        mixer.fadeMusic(0.5);
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4 * 0.5, time: after(context, 1.5) });
    });
});

describe('AudioMixer\'s layers', () => {
    it('fades a layer in on its own volume once its track has loaded, dipping the main music only then, and out again as it goes', async () => {
        const { over, mainBus, context } = await playing();
        const asked = mainBus.gain.events.length;
        over.setOn(true);
        // Its track is still loading: nothing plays, and the main music stays where it was (no quiet gap).
        expect(context.sourcesOf('over')).toEqual([]);
        expect(mainBus.gain.events.slice(asked).filter((event) => event.kind === 'ramp')).toEqual([{ kind: 'ramp', value: 0.4, time: after(context, 1) }]);

        await audio.settle();
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4 * 0.1, time: after(context, 1) });
        const [copy] = context.sourcesOf('over');
        const bus = context.busOf(copy);
        expect(copy).toMatchObject({ loop: true, started: [0] });
        // From silence, on the copy's own volume, with the layer's level set straight to where it belongs.
        expect(context.envelopeOf(copy).gain.events).toEqual([
            { kind: 'set', value: 0, time: 5 },
            { kind: 'ramp', value: 1, time: after(context, 1) },
        ]);
        expect(bus.gain.value).toBe(0.5);
        expect(bus.gain.lastRamp).toBeUndefined();

        over.setOn(false);
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4, time: after(context, 1.25) });
        expect(context.envelopeOf(copy).gain.lastRamp).toEqual({ value: 0, time: after(context, 1.25) });
        expect(copy.stoppedAt).toBe(after(context, 1.25));
        // The layer's level stays put, so the copy's fade out is all that's heard.
        expect(bus.gain.lastRamp).toBeUndefined();
    });

    it('plays a layer from the top each time it comes on, decoding it afresh', async () => {
        const { over, context } = await playing();
        over.setOn(true);
        await audio.settle();
        over.setOn(false);
        over.setOn(true);
        await audio.settle();
        expect(context.sourcesOf('over').map((source) => source.stoppedAt === null)).toEqual([false, true]);
        expect(context.decoded.filter((file) => file === 'over')).toHaveLength(2);
    });

    it('brings a layer back in over its last copy still fading out, with no jump in either', async () => {
        const { over, context } = await playing();
        over.setOn(true);
        await audio.settle();
        const [first] = context.sourcesOf('over');
        const bus = context.busOf(first);
        over.setOn(false);
        over.setOn(true);
        await audio.settle();
        const [, second] = context.sourcesOf('over');
        // The old copy carries on out on its own volume, untouched.
        expect(context.envelopeOf(first).gain.lastRamp).toEqual({ value: 0, time: after(context, 1.25) });
        expect(first.stoppedAt).toBe(after(context, 1.25));
        // The new one comes in from silence through the same level, which eases rather than jumps.
        expect(context.envelopeOf(second).gain.events).toEqual([
            { kind: 'set', value: 0, time: 5 },
            { kind: 'ramp', value: 1, time: after(context, 1) },
        ]);
        expect(bus.gain.events.some((event) => event.kind === 'set' && event.value === 0)).toBe(false);
        expect(bus.gain.lastRamp).toEqual({ value: 0.5, time: after(context, 1) });

        // Once the old copy has gone, a fresh start sets the level outright again.
        over.setOn(false);
        context.currentTime += 2;
        const eased = bus.gain.events.length;
        over.setOn(true);
        await audio.settle();
        expect(bus.gain.events.slice(eased)).toEqual([
            { kind: 'cancel', time: context.currentTime },
            { kind: 'set', value: 0.5, time: context.currentTime },
        ]);
    });

    it('lets a layer that takes over silence the others and hold the main music\'s fades while it sounds', async () => {
        const { mixer, over, overAll, mainBus, context } = await playing();
        over.setOn(true);
        await audio.settle();
        const overBus = context.busOf(context.sourcesOf('over')[0]);

        overAll.setOn(true);
        // Still loading: the other layer plays on and the main music stays under it.
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4 * 0.1, time: after(context, 1.5) });
        expect(overBus.gain.lastRamp).toEqual({ value: 0.5, time: after(context, 1.5) });
        await audio.settle();
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4 * 0.05, time: after(context, 1.5) });
        expect(overBus.gain.lastRamp).toEqual({ value: 0, time: after(context, 1.5) });
        const [copy] = context.sourcesOf('over-all');
        const bus = context.busOf(copy);
        expect(bus.gain.value).toBe(0.6);
        expect(context.envelopeOf(copy).gain.lastRamp).toEqual({ value: 1, time: after(context, 2) });

        const asked = mainBus.gain.events.length;
        mixer.fadeMusic(0.5);
        expect(mainBus.gain.events).toHaveLength(asked);

        overAll.setOn(false);
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4 * 0.5 * 0.1, time: after(context, 3) });
        expect(overBus.gain.lastRamp).toEqual({ value: 0.5, time: after(context, 3) });
        expect(context.envelopeOf(copy).gain.lastRamp).toEqual({ value: 0, time: after(context, 3) });
        expect(copy.stoppedAt).toBe(after(context, 3));
        expect(bus.gain.lastRamp).toBeUndefined();
    });

    it('starts a layer silent that comes on while another has taken over, and brings it up as that one goes', async () => {
        const { over, overAll, context } = await playing();
        overAll.setOn(true);
        await audio.settle();
        over.setOn(true);
        await audio.settle();
        const overBus = context.busOf(context.sourcesOf('over')[0]);
        expect(overBus.gain.value).toBe(0);

        overAll.setOn(false);
        expect(overBus.gain.lastRamp).toEqual({ value: 0.5, time: after(context, 3) });
    });

    it('plays a layer quieter and dull through a wall, without dipping the main music, and opens it up on going in', async () => {
        const { over, mainBus, context } = await playing();
        over.setThroughWall(0.5);
        await audio.settle();
        const [copy] = context.sourcesOf('over');
        const bus = context.busOf(copy);
        const filter = context.filterAfter(bus);
        expect(filter.frequency.lastTarget).toEqual({ value: 400, time: 5, ease: 0.2 });
        expect(bus.gain.value).toBe(0.5 * 0.5 * 0.5);
        expect(context.envelopeOf(copy).gain.lastRamp).toEqual({ value: 1, time: after(context, 1) });
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4, time: after(context, 0.4) });

        const asked = bus.gain.events.length;
        over.setThroughWall(0.51);
        expect(bus.gain.events).toHaveLength(asked);
        over.setThroughWall(0.8);
        expect(bus.gain.lastRamp).toEqual({ value: 0.5 * 0.5 * 0.8, time: after(context, 0.4) });

        over.setOn(true);
        expect(filter.frequency.lastTarget).toEqual({ value: 20000, time: 5, ease: 0.2 });
        expect(bus.gain.lastRamp).toEqual({ value: 0.5, time: after(context, 1) });
        expect(mainBus.gain.lastRamp).toEqual({ value: 0.4 * 0.1, time: after(context, 1) });

        over.setOn(false);
        over.setThroughWall(0);
        expect(copy.stoppedAt).toBe(after(context, 1.25));
    });

    it('plays the music asked for before there was sound, once there is', async () => {
        const mixer = new AudioMixer(SETTINGS, seeded());
        const over = mixer.addLayer(OVER);
        mixer.startMusic();
        over.setOn(true);
        await audio.settle();
        mixer.unlock();
        await audio.settle();
        const context = FakeAudioContext.last!;
        expect(context.sourcesOf('theme')).toHaveLength(1);
        expect(context.sourcesOf('over')).toHaveLength(1);
    });
});

describe('AudioMixer\'s muffle', () => {
    it('muffles everything and clears again, easing there', async () => {
        const { mixer, context } = await unlocked();
        expect(context.muffle.frequency.value).toBe(20000);
        mixer.setMuffled(1);
        expect(context.muffle.frequency.lastTarget).toEqual({ value: 300, time: 5, ease: 0.2 });
        mixer.setMuffled(0.5);
        expect(context.muffle.frequency.lastTarget?.value).toBeCloseTo(20000 * Math.sqrt(300 / 20000));
        mixer.setMuffled(0);
        expect(context.muffle.frequency.lastTarget).toEqual({ value: 20000, time: 5, ease: 0.2 });
    });

    it('starts muffled if it was asked to be before there was sound', () => {
        const mixer = new AudioMixer(SETTINGS);
        mixer.setMuffled(2);
        mixer.unlock();
        expect(FakeAudioContext.last!.muffle.frequency.value).toBe(300);
    });
});

describe('AudioMixer\'s mute switch', () => {
    it('remembers being muted under its own key, and starts muted next time', () => {
        const first = new AudioMixer(SETTINGS);
        expect(first.muted).toBe(false);
        first.setMuted(true);
        expect(audio.storage.get('test-muted')).toBe('1');
        expect([...audio.storage.keys()]).toEqual(['test-muted']);

        const next = new AudioMixer(SETTINGS);
        expect(next.muted).toBe(true);
        next.unlock();
        expect(FakeAudioContext.last!.master.gain.value).toBe(0);
        next.setMuted(false);
        expect(audio.storage.get('test-muted')).toBe('0');
        expect(FakeAudioContext.last!.master.gain.value).toBe(1);

        expect(new AudioMixer({ ...SETTINGS, muteKey: 'another' }).muted).toBe(false);
    });

    it('carries on unmuted, and without a fuss, where storage isn\'t allowed', () => {
        vi.unstubAllGlobals();
        installFakeWebAudio({ storageThrows: true });
        const mixer = new AudioMixer(SETTINGS);
        expect(mixer.muted).toBe(false);
        expect(() => mixer.setMuted(true)).not.toThrow();
        expect(mixer.muted).toBe(true);
    });
});

describe('AudioMixer\'s hush and live music', () => {
    it('hushes the main music and every layer together, the tracks playing on, and brings them back', async () => {
        const { mixer, over, mainBus, context } = await playing();
        over.setOn(true);
        await audio.settle();
        const overBus = context.busOf(context.sourcesOf('over')[0]);
        const [allMusic] = mainBus.outputs as FakeGain[];
        // The layer's heard-through-a-wall low-pass comes after its bus, then into all the music.
        expect(context.filterAfter(overBus).outputs).toEqual([allMusic]);
        expect(allMusic.outputs).toEqual([context.master]);
        mixer.hushMusic(true, 0.5);
        expect(allMusic.gain.lastRamp).toEqual({ value: 0, time: after(context, 0.5) });
        expect(context.sourcesOf('theme')[0].stoppedAt).toBeNull();
        mixer.hushMusic(false, 0.5);
        expect(allMusic.gain.lastRamp).toEqual({ value: 1, time: after(context, 0.5) });
    });

    it('gives music made as it plays an output of its own, past the hush but through the mute, once there is sound', async () => {
        const mixer = new AudioMixer(SETTINGS, seeded());
        expect(mixer.liveMusicOut()).toBeNull();
        mixer.unlock();
        await audio.settle();
        const out = mixer.liveMusicOut()!;
        const context = FakeAudioContext.last!;
        expect(out.context).toBe(context as unknown as AudioContext);
        expect((out.output as unknown as FakeGain).outputs).toEqual([context.master]);
        mixer.hushMusic(true, 0.5);
        expect((out.output as unknown as FakeGain).gain.lastRamp).toBeUndefined();
    });
});

