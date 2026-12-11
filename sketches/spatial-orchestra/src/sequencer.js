import { orbitStep, STEPS } from './spatial.js';
import { strikeObject } from './sound-visuals.js';

const startLead = .055;

// Shared sixteenth-note clock; the cue is scheduled on Web Audio time and
// the visual playhead follows that same clock.
export class Sequencer {
  constructor(audio) {
    this.audio = audio;
  }

  bpm = 92;
  mode = null;
  next = 0;
  step = 0;
  tick = 0;
  last = -1;
  cues = [];

  get interval() { return 60 / this.bpm / 4; }

  get position() {
    if (this.mode !== 'sequencer' || !this.audio.running) return null;
    const fraction = (this.audio.time - this.next) / this.interval;
    return (this.step + STEPS + fraction) % STEPS / STEPS;
  }

  entryAt(position) {
    const progress = position * STEPS;
    const step = Math.ceil(progress);
    return { step: step % STEPS, wait: step - progress };
  }

  checkpoint() {
    const now = this.audio.time;
    // A step scheduled just ahead of the clock has not been heard yet.
    const pending = this.last > now;
    return {
      step: (this.step + STEPS - (pending ? 1 : 0)) % STEPS,
      wait: Math.max(0, ((pending ? this.last : this.next) - now) / this.interval),
    };
  }

  setMode(mode, checkpoint) {
    this.mode = mode;
    this.next = this.audio.time + (checkpoint ? Math.max(.008, checkpoint.wait * this.interval) : startLead);
    this.step = checkpoint?.step ?? 0;
    this.tick = 0;
    this.last = -1;
    this.cues.length = 0;
  }

  setTempo(bpm) {
    const now = this.audio.time;
    const remaining = (this.next - now) / this.interval;
    this.bpm = bpm;
    if (this.mode) this.next = now + remaining * this.interval;
  }

  cancel(object) {
    this.cues = this.cues.filter(cue => cue.object !== object);
    this.audio.cancelPending(object);
  }

  update(objects, dragging) {
    if (!this.mode || !this.audio.running) return null;
    const now = this.audio.time;
    if (this.next < now) {
      const missed = Math.ceil((now - this.next) / this.interval);
      this.step = (this.step + missed) % STEPS;
      this.tick += missed;
      this.next += missed * this.interval;
    }
    if (this.next <= now + .045) {
      const step = this.step;
      const ambient = this.mode === 'ambient';
      const countGain = ambient ? Math.min(.84, 1.6 / Math.sqrt(objects.length)) : .86;
      for (const object of objects) {
        const offset = object.instrument.steps;
        const patternStep = (step - (object.type === 'keys' ? (object.id % 4) * 2 : 0) + STEPS) % STEPS;
        const due = ambient ? offset.includes(patternStep) : object !== dragging && orbitStep(object) === step;
        if (!due) continue;
        const strength = countGain * (step % 4 === 0 ? 1 : .77);
        const timing = this.audio.play(object, strength, this.next, this.mode);
        if (timing) this.cues.push({ object, strength, timing, tick: this.tick });
      }
      this.last = this.next;
      this.next += this.interval;
      this.step = (step + 1) % STEPS;
      this.tick++;
    }
    while (this.cues.length && this.cues[0].timing.start <= now) {
      const { object, strength, timing, tick } = this.cues.shift();
      strikeObject(object, strength, this.mode, timing, this.mode === 'sequencer' ? tick : null);
    }
    return this.position;
  }
}
