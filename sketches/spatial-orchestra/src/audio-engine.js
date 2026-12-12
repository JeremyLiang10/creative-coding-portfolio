import { clamp, pitchFor, RADIUS } from './spatial.js';

// Measured offsets in cents follow the corresponding notes above each row.
const sampleBanks = {
  guitar: { label: 'Guitar', notes: [48, 50, 52, 55, 57, 60, 62, 64],
    cents: { pluck: [4, 3, 1, 7, 9, 16, 10, 6], accent: [7, 7, 3, 9, 12, 20, 13, 7] }, level: .55 },
  guzheng: { label: 'Guzheng', notes: [45, 50, 53, 55, 57, 60, 62],
    cents: { pluck: [25, 17, 10, 10, 17, 15, 4] }, level: .49 },
};
export const isSampleInstrument = type => Object.hasOwn(sampleBanks, type);
const frequency = midi => 440 * 2 ** ((midi - 69) / 12);
const harmonyLevel = (object, proximity) => object.type === 'chord'
  ? .035 + proximity * .34
  : .008 + proximity * .14;

function pluckStart(buffer) {
  const samples = buffer.getChannelData(0);
  const window = Math.max(1, Math.round(.003 * buffer.sampleRate));
  const levels = Array.from({ length: Math.min(33, Math.floor(samples.length / window)) }, (_, i) => {
    let square = 0;
    for (let j = i * window; j < (i + 1) * window; j++) square += samples[j] ** 2;
    return Math.sqrt(square / window);
  });
  const threshold = Math.max(.016, Math.max(...levels) * .16);
  const onset = levels.findIndex((level, i) => level >= threshold && levels[i + 1] >= threshold);
  return Math.max(0, onset - 1) * window / buffer.sampleRate;
}

export class AudioEngine {
  context = null;
  volume = 1;
  buses = new Map();
  samples = new Map();
  sampleLoads = new Map();

  get running() { return this.context?.state === 'running'; }
  get time() { return this.context?.currentTime ?? 0; }

  setVolume(value) {
    this.volume = clamp(value, 0, 1);
    this.volumeOutput?.gain.setTargetAtTime(this.volume, this.time, .025);
  }

  async enable() {
    if (!this.context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      const context = this.context = new AudioContext();
      this.master = context.createGain();
      this.master.gain.value = .56;
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -15;
      this.volumeOutput = context.createGain();
      this.volumeOutput.gain.value = this.volume;
      this.master.connect(compressor).connect(this.volumeOutput).connect(context.destination);
      this.noise = context.createBuffer(1, Math.floor(context.sampleRate * .3), context.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    await this.context.resume();
    if (!this.running) throw new Error('Audio context did not resume');
  }

  loadSampleBank(type) {
    if (!isSampleInstrument(type) || this.samples.has(type)) return Promise.resolve(true);
    if (this.sampleLoads.has(type)) return this.sampleLoads.get(type);
    const bank = sampleBanks[type];
    const load = Promise.allSettled(Object.entries(bank.cents).flatMap(([articulation, corrections]) =>
      bank.notes.map(async (midi, i) => {
        const name = `${articulation}-${midi}`;
        const url = new URL(`../assets/${type}/${name}.wav`, import.meta.url);
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load ${type}/${name}`);
        const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        return [name, { buffer, offset: pluckStart(buffer), cents: corrections[i] }];
      }),
    )).then(results => {
      const failure = results.find(result => result.status === 'rejected');
      if (failure) {
        console.warn(failure.reason);
        return false;
      }
      this.samples.set(type, Object.fromEntries(results.map(result => result.value)));
      return true;
    }).finally(() => this.sampleLoads.delete(type));
    this.sampleLoads.set(type, load);
    return load;
  }

  async loadSamples() {
    const missing = await Promise.all(Object.entries(sampleBanks).map(async ([type, bank]) =>
      await this.loadSampleBank(type) ? null : bank.label));
    return missing.filter(Boolean);
  }

  createBus(object) {
    const context = this.context;
    const filter = context.createBiquadFilter();
    const level = context.createGain();
    const pan = context.createStereoPanner();
    const delay = context.createDelay(.6);
    const wet = context.createGain();
    const output = context.createGain();
    const bus = { filter, level, pan, delay, wet, output, voices: new Set() };
    filter.connect(level).connect(pan);
    pan.connect(output);
    pan.connect(delay).connect(wet).connect(output);
    output.connect(this.master);
    this.buses.set(object, bus);
    object.audio = bus;
    return bus;
  }

  setParameters(object, bus, ambient, immediate = false) {
    const now = this.time;
    const close = ambient ? object.proximity : 0;
    const motion = ambient ? object.motion : 0;
    const turn = (.5 + .5 * Math.sin(object.rotation)) * .95 + .52;
    const set = (param, value) => {
      if (immediate) param.setValueAtTime(value, now);
      else param.setTargetAtTime(value, now, .065);
    };
    set(bus.filter.frequency, object.instrument.filter * turn * (1 + .8 * motion + .36 * close));
    const strings = isSampleInstrument(object.type);
    set(bus.filter.Q, strings ? .62 + .14 * close : .45 + 2.4 * close + motion * 1.8);
    set(bus.level.gain, object.instrument.level * object.size ** 1.15);
    set(bus.pan.pan, clamp(object.position.x / RADIUS, -.86, .86));
    set(bus.delay.delayTime, .18);
    set(bus.wet.gain, strings ? .015 + .09 * close : .02 + .38 * close);
    const root = pitchFor(object);
    for (const voice of bus.voices) {
      if (voice.start > now) continue;
      for (const { oscillator, interval } of voice.oscillators) {
        set(oscillator.frequency, frequency(root + interval));
        set(oscillator.detune, motion * 18);
      }
      if (voice.harmony) set(voice.harmony, harmonyLevel(object, close));
    }
  }

  update(ambient) {
    if (!this.running) return;
    for (const [object, bus] of this.buses) this.setParameters(object, bus, ambient);
  }

  play(object, strength, time = this.time, kind = 'touch') {
    const bank = sampleBanks[object.type];
    const samples = this.samples.get(object.type);
    if (!this.running || (bank && !samples)) return;
    const context = this.context;
    const existing = this.buses.get(object);
    const bus = existing ?? this.createBus(object);
    const ambient = kind === 'ambient';
    const clap = object.type === 'drum' && kind === 'clap';
    this.setParameters(object, bus, ambient, !existing);
    const start = Math.max(time, this.time + .007);
    const root = pitchFor(object);
    const close = ambient ? object.proximity : 0;
    const voice = { start, kind, nodes: [], sources: [], oscillators: [], harmony: null };
    const envelope = context.createGain();
    envelope.connect(bus.filter);
    voice.nodes.push(envelope);
    bus.voices.add(voice);

    const addSource = (source, destination) => {
      voice.sources.push(source);
      voice.nodes.push(source);
      source.connect(destination);
      source.onended = () => {
        voice.remaining--;
        if (voice.remaining > 0) return;
        bus.voices.delete(voice);
        for (const node of voice.nodes) node.disconnect();
      };
    };
    const tone = (interval, waveform, amplitude, tracksPitch = true) => {
      const oscillator = context.createOscillator();
      oscillator.type = waveform;
      oscillator.frequency.value = frequency(root + interval);
      const gain = context.createGain();
      gain.gain.value = amplitude;
      gain.connect(envelope);
      voice.nodes.push(gain);
      addSource(oscillator, gain);
      if (tracksPitch) voice.oscillators.push({ oscillator, interval });
      return { oscillator, gain };
    };

    let duration;
    let level;
    let attack = .012;
    let naturalTail = false;
    let sampleOffset = 0;
    switch (object.type) {
      case 'keys':
        duration = .55;
        level = .14;
        tone(0, 'sine', 1);
        tone(12, 'sine', .22);
        if (ambient) voice.harmony = tone(7, 'sine', harmonyLevel(object, close)).gain.gain;
        break;
      case 'bass':
        duration = .36;
        level = .19;
        tone(0, 'triangle', 1);
        tone(12, 'sine', .13);
        break;
      case 'chord':
        duration = .96;
        attack = .06;
        level = .13;
        tone(0, 'triangle', .7);
        tone(12, 'sine', .38);
        voice.harmony = tone(7, 'triangle', ambient ? harmonyLevel(object, close) : .38).gain.gain;
        break;
      case 'guitar':
      case 'guzheng': {
        const isGuitar = object.type === 'guitar';
        const articulation = isGuitar && kind === 'pluck' && strength >= .56 ? 'accent' : 'pluck';
        const midi = bank.notes.reduce((best, note) => Math.abs(note - root) < Math.abs(best - root) ? note : best);
        const sample = samples[`${articulation}-${midi}`];
        const source = context.createBufferSource();
        source.buffer = sample.buffer;
        sampleOffset = sample.offset;
        const rate = 2 ** ((root - midi - sample.cents / 100) / 12);
        source.playbackRate.value = rate;
        duration = (source.buffer.duration - sampleOffset) / rate;
        attack = .0025;
        level = bank.level;
        naturalTail = true;
        addSource(source, envelope);
        break;
      }
      case 'drum':
        if (!clap && object.position.y < 2.35) {
          duration = .23;
          level = .28;
          const { oscillator } = tone(0, 'sine', 1, false);
          const low = frequency(root) * .68;
          oscillator.frequency.setValueAtTime(low * 2.8, start);
          oscillator.frequency.exponentialRampToValueAtTime(low, start + .15);
        } else {
          duration = clap ? .16 : .13;
          attack = clap ? .003 : .012;
          level = clap ? .24 : .15;
          const source = context.createBufferSource();
          source.buffer = this.noise;
          source.playbackRate.value = .94 + object.position.y * .08;
          const highpass = context.createBiquadFilter();
          highpass.type = 'highpass';
          highpass.frequency.value = clap ? 1650 : 1800 + (root - 36) * 120;
          highpass.connect(envelope);
          voice.nodes.push(highpass);
          addSource(source, highpass);
        }
        break;
    }
    envelope.gain.setValueAtTime(.0001, start);
    envelope.gain.exponentialRampToValueAtTime(level * strength, start + attack);
    if (clap) {
      envelope.gain.exponentialRampToValueAtTime(level * strength * .22, start + .011);
      envelope.gain.exponentialRampToValueAtTime(level * strength * .74, start + .017);
    }
    if (naturalTail) {
      const fade = Math.min(duration * .34, .16);
      envelope.gain.setValueAtTime(level * strength, start + duration - fade);
      envelope.gain.linearRampToValueAtTime(.0001, start + duration);
    } else {
      envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
    }
    voice.remaining = voice.sources.length;
    for (const source of voice.sources) {
      if (naturalTail) source.start(start, sampleOffset);
      else source.start(start);
      source.stop(start + duration + .018);
    }
    return { start, duration, attack };
  }

  cancelPending(object) {
    const bus = this.buses.get(object);
    if (!bus) return;
    const now = this.time;
    for (const voice of bus.voices) {
      if (voice.kind === 'sequencer' && voice.start > now) {
        for (const source of voice.sources) source.stop(now);
      }
    }
  }

  release(object) {
    const bus = this.buses.get(object);
    if (!bus) return;
    this.buses.delete(object);
    object.audio = null;
    const now = this.time;
    bus.output.gain.setTargetAtTime(0, now, .006);
    for (const voice of bus.voices) {
      for (const source of voice.sources) source.stop(voice.start > now ? now : now + .025);
    }
    setTimeout(() => {
      for (const key of ['filter', 'level', 'pan', 'delay', 'wet', 'output']) bus[key].disconnect();
      for (const voice of bus.voices) for (const node of voice.nodes) node.disconnect();
      bus.voices.clear();
    }, 52);
  }

  silence() {
    for (const object of this.buses.keys()) this.release(object);
  }
}
