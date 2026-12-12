import { AudioEngine, isSampleInstrument } from './audio-engine.js';
import { bindHandControls } from './hand-controls.js';
import { createScenePicker } from './scene-picker.js';
import { bindInteraction } from './interaction.js';
import { createStage } from './scene.js';
import { Sequencer } from './sequencer.js';
import { animateObject, createSoundObject, disposeObject, instruments, moveObject, originalArrangement } from './sound-objects.js';
import { clamp, createRelationships, MAX_OBJECTS, snapToStep, STEPS, TAU } from './spatial.js';
import { createWaveInterference } from './wave-interference.js';
import { bindUI } from './ui.js';
import { clearSoundVisual, strikeObject } from './sound-visuals.js';

const error = document.getElementById('error');

function start() {
  const stage = createStage(document.getElementById('stage'));
  const audio = new AudioEngine();
  const clock = new Sequencer(audio);
  const updateRelationships = createRelationships(stage.scene);
  const interference = createWaveInterference(stage, audio);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const objects = [];
  const meshes = [];
  const picker = createScenePicker(stage.camera, meshes, stage.deckControls);
  const clapDrum = { type: 'drum', instrument: instruments.drum, position: { x: 0, y: 2.65 },
    size: 1, rotation: .4, proximity: 0, motion: 0 };
  let serial = 0;
  let selected = null;
  let lastInstrument = 'keys';
  let hovered = null;
  let dragging = null;
  let dragOrigin = null;
  let guidesVisible = true;
  let mode = 'performance';
  let tool = 'arrange';
  let looping = true;
  let ambientPaused = false;
  let playbackPosition = null;
  let freeRecordPhase = 0;
  let freeRecordAt = performance.now();
  let audible = false;
  let unlocking = false;
  let playbackRevision = 0;
  let previewRequest = 0;

  function refresh() {
    ui.state(mode, tool, looping, audible);
    ui.inspect(selected, tool);
  }

  function select(object) {
    if (selected !== object) {
      previewRequest++;
      ui.previewLoading(false);
    }
    selected = object;
    ui.inspect(selected, tool);
  }

  function setVolume(value) {
    const percent = Math.round(clamp(value, 0, 1) * 100);
    audio.setVolume(percent / 100);
    stage.setVolume(percent / 100);
    ui.volume(percent);
  }

  function placement() {
    if (!guidesVisible || mode !== 'performance' || !dragging) return null;
    const { x, z } = dragging.position;
    if (Math.hypot(x - dragOrigin.x, z - dragOrigin.z) < .08) return null;
    return snapToStep(dragging.position);
  }

  function create(type, x, y, z) {
    const object = createSoundObject(stage, ++serial, type, x, y, z);
    objects.push(object);
    meshes.push(object.mesh);
    return object;
  }

  function remove(object) {
    if (!object) return;
    if (dragging === object) {
      handInput.reset();
      interaction.reset();
    }
    if (hovered === object) hovered = null;
    clock.cancel(object);
    interference.forget(object);
    audio.release(object);
    const index = objects.indexOf(object);
    objects.splice(index, 1);
    meshes.splice(index, 1);
    disposeObject(object);
    if (selected === object) select(null);
    ui.count(objects.length);
  }

  function recordPosition(now) {
    return clock.position ?? (freeRecordPhase + Math.max(0, now - freeRecordAt) / (1000 * clock.interval * STEPS)) % 1;
  }

  function restart(checkpoint) {
    playbackRevision++;
    const now = performance.now();
    freeRecordPhase = recordPosition(now);
    freeRecordAt = now;
    interference.clear();
    audio.silence();
    for (const object of objects) clearSoundVisual(object);
    const clockMode = mode === 'ambient' && !ambientPaused ? 'ambient' : looping ? 'sequencer' : null;
    clock.setMode(audible ? clockMode : null, clockMode === 'sequencer' && audible ? clock.entryAt(freeRecordPhase) : checkpoint);
    if (clock.mode === 'sequencer') clock.update(objects, dragging);
    refresh();
  }

  function reset() {
    lastInstrument = 'keys';
    playbackPosition = null;
    setTool('arrange');
    handInput.reset();
    interaction.reset();
    for (const object of [...objects]) remove(object);
    serial = 0;
    for (const placement of originalArrangement) create(...placement);
    ui.count(objects.length);
    restart();
  }

  function setTool(next) {
    if (tool === next) return;
    handInput.reset();
    interaction.reset();
    hovered = null;
    tool = next;
    refresh();
  }

  function setPlayback(playing) {
    if (!audible) return 'Click Enable sound before using the playback gesture.';
    if (playing !== (mode === 'ambient' ? !ambientPaused : looping)) {
      if (mode === 'ambient') ambientPaused = !playing;
      else looping = playing;
      const resumeFrom = playing ? playbackPosition : null;
      playbackPosition = !playing && mode === 'ambient' ? clock.checkpoint() : null;
      restart(resumeFrom);
    }
    return null;
  }

  function togglePlayback() {
    const playing = mode === 'ambient' ? ambientPaused : !looping;
    const message = setPlayback(playing);
    if (message) return message;
    return playing ? 'Playback started · Relax your fingers' : 'Playback paused · Relax your fingers';
  }

  function transport() {
    if (audible) togglePlayback();
    else {
      if (mode === 'performance') looping = true;
      void enableSound();
    }
  }

  function add(type) {
    if (objects.length >= MAX_OBJECTS) return;
    const y = { keys: 2.15, bass: 1.03, chord: 2.6, drum: 1.35, guitar: 2.45, guzheng: 1.95 }[type];
    let best = -Infinity;
    let position = [0, y, 0];
    for (const radius of [1.85, 2.8, 3.8]) {
      for (let i = 0; i < 12; i++) {
        const angle = ((i * 5 + serial) % 12) / 12 * TAU;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        let score = 2.5 - radius * .12;
        for (const object of objects) {
          score = Math.min(score, Math.hypot(x - object.position.x, (y - object.position.y) * .45, z - object.position.z));
        }
        if (score > best) {
          best = score;
          position = [x, y, z];
        }
      }
    }
    setTool('arrange');
    const object = create(type, ...position);
    lastInstrument = type;
    select(object);
    ui.count(objects.length);
    return object;
  }

  const ui = bindUI({
    add, reset,
    remove: () => remove(selected),
    mode(next) {
      if (mode === next) return;
      setTool('arrange');
      handInput.reset();
      interaction.reset();
      mode = next;
      looping = next === 'performance';
      ambientPaused = false;
      playbackPosition = null;
      restart();
    },
    tool: setTool,
    async preview() {
      const object = selected;
      if (!object || mode !== 'performance') return;
      const request = ++previewRequest;
      if (looping && audible) togglePlayback();
      if (!audible) {
        looping = false;
        await enableSound();
      }
      if (!audible || mode !== 'performance' || request !== previewRequest) return;
      if (isSampleInstrument(object.type)) {
        const revision = playbackRevision;
        ui.previewLoading(true);
        const ready = await audio.loadSampleBank(object.type);
        if (request !== previewRequest) return;
        ui.previewLoading(false);
        if (!ready || revision !== playbackRevision) return;
      }
      const timing = audio.play(object, .86, audio.time, 'preview');
      if (timing) strikeObject(object, .86, 'preview', timing);
    },
    view(next) {
      handInput.reset();
      const view = stage.toggleView(next);
      handInput.setFirstPerson(view === 'first');
      return view;
    },
    guides(visible) {
      guidesVisible = visible;
      stage.setGuides(visible);
    },
    volume: setVolume,
    sequence: transport,
    audio() {
      playbackPosition = null;
      if (audible) {
        audible = false;
        restart();
      } else {
        ambientPaused = false;
        void enableSound();
      }
    },
    transform(key, value) {
      if (!selected) return;
      if (key === 'height') {
        moveObject(selected, selected.position.x, value, selected.position.z, .08);
      } else {
        selected[key] = value;
      }
      ui.inspect(selected, tool);
    },
  });

  async function enableSound() {
    if (unlocking) return;
    unlocking = true;
    try {
      await audio.enable();
      error.hidden = true;
      error.textContent = '';
      audible = true;
      restart();
      void audio.loadSamples().then(missingBanks => {
        if (!audible || !missingBanks.length) return;
        error.textContent = `${missingBanks.join(' and ')} samples could not load. Toggle sound to retry.`;
        error.hidden = false;
      });
    } catch (cause) {
      console.warn(cause);
      error.textContent = 'Sound could not start. Click Enable sound to try again.';
      error.hidden = false;
      refresh();
    } finally {
      unlocking = false;
    }
  }

  const actions = {
    tool: () => tool,
    hasObject: object => objects.includes(object),
    selection: () => selected,
    edit(kind, target) {
      if (kind === 'add') {
        const object = add(selected?.type ?? lastInstrument);
        return object ? `${object.instrument.name} added · Relax your fingers` : 'Instrument limit reached.';
      }
      if (!target || target !== selected) return 'Select an instrument before deleting.';
      const name = target.instrument.name;
      remove(target);
      return `${name} removed · Relax your fingers`;
    },
    togglePlayback,
    setTonearm(playing) {
      return setPlayback(playing) ?? (playing ? 'Tonearm down · Playing' : 'Tonearm up · Paused');
    },
    clap(strength) {
      stage.clap(strength);
      if (audible) audio.play(clapDrum, strength, audio.time, 'clap');
    },
    select,
    hover: object => { hovered = object; },
    drag(object) {
      dragging = object;
      dragOrigin = object ? { x: object.position.x, z: object.position.z } : null;
      if (object && clock.mode === 'sequencer') clock.cancel(object);
    },
    place(object) {
      if (object !== dragging) return;
      const target = placement();
      if (!target) return;
      moveObject(object, target.x, object.position.y, target.z, .10);
      ui.inspect(selected, tool);
    },
    changed: () => ui.inspect(selected, tool),
    play(object, strength, kind) {
      if (mode !== 'performance') return;
      object.contactTime = .19;
      const timing = audible ? audio.play(object, strength, audio.time, kind) : null;
      strikeObject(object, strength, kind, timing);
    },
  };
  const interaction = bindInteraction(stage, {
    ...actions,
    getVolume: () => audio.volume,
    volume: setVolume,
    transport,
    playbackLabel: () => clock.mode ? 'Tonearm · Click to pause' : 'Tonearm · Click to play',
    useMouse: force => handInput.useMouse(force),
  }, picker);
  const handInput = bindHandControls(stage, {
    ...actions,
    mouseBusy: () => interaction.busy,
  }, picker);

  setVolume(audio.volume);
  reset();
  let previous = performance.now();
  let nextAudioUpdate = 0;
  function frame(now) {
    const dt = Math.min(.06, (now - previous) / 1000);
    previous = now;
    handInput.frame(now);
    updateRelationships(objects, dt);
    const phase = clock.update(objects, dragging);
    if (now >= nextAudioUpdate) {
      audio.update(mode === 'ambient');
      nextAudioUpdate = now + 32;
    }
    const editing = tool === 'arrange' ? selected : null;
    for (const object of objects) {
      animateObject(object, dt, now, stage.camera, editing === object, hovered === object, reducedMotion.matches, handInput.held === object);
    }
    ui.fusion(interference.update(objects, selected, now, dt, reducedMotion.matches, audible, {
      timeline: mode === 'performance', sequencing: clock.mode === 'sequencer', interval: clock.interval, dragging,
    }));
    stage.highlightStep(placement()?.step ?? null);
    stage.render(dt, {
      recordPhase: phase ?? recordPosition(now),
      playing: Boolean(clock.mode) && audio.running,
      sequencing: phase !== null,
      reduceMotion: reducedMotion.matches,
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

try {
  start();
} catch (cause) {
  console.error(cause);
  error.textContent = 'The 3D scene could not start. Open this page in a browser with WebGL enabled.';
  error.hidden = false;
}
