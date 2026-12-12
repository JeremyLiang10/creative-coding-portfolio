import { MAX_HEIGHT, MAX_OBJECTS, MIN_HEIGHT, noteName, orbitStep, pitchFor, STEPS } from './spatial.js';

const byId = id => document.getElementById(id);
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

export function bindUI(actions) {
  const controls = {
    ambient: byId('ambient'), performance: byId('performance'), sequence: byId('sequence'),
    arrange: byId('arrange'), touch: byId('touch'), pluck: byId('pluck'),
    pitch: byId('pitch'), step: byId('step'), selection: byId('selection'),
    description: byId('instrument-description'), preview: byId('preview-note'),
    height: byId('height'), size: byId('size'), rotation: byId('rotation'),
    audio: byId('audio'), volume: byId('volume'), volumeReadout: byId('volume-readout'), inspector: byId('inspector'),
    pairTitle: byId('pair-title'), pairTiming: byId('pair-timing'), pairEffect: byId('pair-effect'),
    count: byId('count'), hint: byId('hint'),
  };
  const addButtons = [...document.querySelectorAll('[data-type]')];
  for (const button of addButtons) button.onclick = () => actions.add(button.dataset.type);
  for (const mode of ['ambient', 'performance']) controls[mode].onclick = () => actions.mode(mode);
  for (const tool of ['arrange', 'touch', 'pluck']) controls[tool].onclick = () => actions.tool(tool);
  controls.audio.onclick = actions.audio;
  controls.sequence.onclick = actions.sequence;
  controls.preview.onclick = actions.preview;
  byId('remove').onclick = actions.remove;
  byId('reset').onclick = actions.reset;
  const topView = byId('view');
  const firstPerson = byId('first-person');
  function changeView(next) {
    const view = actions.view(next);
    topView.textContent = view === 'top' ? '3D view' : 'Top view';
    topView.setAttribute('aria-pressed', view === 'top');
    firstPerson.setAttribute('aria-pressed', view === 'first');
  }
  topView.onclick = () => changeView('top');
  firstPerson.onclick = () => changeView('first');
  byId('guides').onclick = event => {
    const visible = event.currentTarget.getAttribute('aria-pressed') !== 'true';
    event.currentTarget.setAttribute('aria-pressed', visible);
    actions.guides(visible);
  };
  controls.volume.oninput = event => actions.volume(event.currentTarget.valueAsNumber / 100);
  controls.height.min = MIN_HEIGHT;
  controls.height.max = MAX_HEIGHT;
  for (const key of ['height', 'size', 'rotation']) {
    controls[key].oninput = event => actions.transform(key, Number(event.target.value));
  }
  document.addEventListener('keydown', event => {
    if (event.target.closest?.('button, input') || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.code === 'Space') {
      event.preventDefault();
      actions.sequence();
    } else if (['Delete', 'Backspace'].includes(event.code)) {
      event.preventDefault();
      actions.remove();
    } else if (event.code === 'Escape') {
      actions.tool('arrange');
    }
  });

  return {
    previewLoading(loading) {
      controls.preview.disabled = loading;
      setText(controls.preview, loading ? 'Loading samples…' : 'Hear this sound');
    },
    volume(value) {
      controls.volume.value = value;
      const percent = `${value}%`;
      setText(controls.volumeReadout, `Volume ${percent}`);
      controls.volume.setAttribute('aria-valuetext', percent);
    },
    state(mode, tool, sequence, audio) {
      for (const key of ['ambient', 'performance']) controls[key].setAttribute('aria-pressed', mode === key);
      for (const key of ['arrange', 'touch', 'pluck']) controls[key].setAttribute('aria-pressed', tool === key);
      for (const key of ['touch', 'pluck', 'sequence']) controls[key].hidden = mode === 'ambient';
      const sequencing = mode === 'performance' && sequence && audio;
      controls.sequence.setAttribute('aria-pressed', sequencing);
      controls.sequence.textContent = sequencing ? 'Pause sequencer' : 'Play sequencer';
      controls.preview.hidden = mode !== 'performance';
      controls.audio.textContent = audio ? 'Mute sound' : 'Enable sound';
      controls.audio.setAttribute('aria-pressed', audio);
      controls.hint.textContent = {
        arrange: mode === 'performance' ? 'Select an instrument to hear it · Move it around the record to change when it plays'
          : 'Drag to move · Shift + drag to lift · Right-drag to orbit · Scroll to zoom',
        touch: 'Click a shape to play it · Right-drag to orbit · Esc to arrange',
        pluck: 'Sweep across a shape without pressing · Right-drag to orbit · Esc to arrange',
      }[tool];
    },
    inspect(object, tool) {
      controls.inspector.hidden = !object || tool !== 'arrange';
      if (!object) return;
      controls.selection.textContent = `${object.instrument.name} · ${object.instrument.sound}`;
      setText(controls.description, object.instrument.description);
      controls.pitch.textContent = object.type === 'drum' && object.position.y >= 2.35 ? 'Noise hit' : noteName(pitchFor(object));
      controls.step.textContent = `Step ${orbitStep(object) + 1} of ${STEPS}`;
      controls.height.value = object.position.y;
      controls.size.value = object.size;
      controls.rotation.value = object.rotation;
    },
    fusion(pair) {
      if (controls.inspector.hidden) return;
      setText(controls.pairTitle, pair ? `With ${pair.other}` : 'Play a pair');
      setText(controls.pairTiming, pair?.timing ?? 'Move a different instrument close to this one.');
      setText(controls.pairEffect, pair?.effect ?? '');
      controls.pairEffect.hidden = !pair?.effect;
    },
    count(count) {
      controls.count.textContent = `${count} ${count === 1 ? 'object' : 'objects'}`;
      for (const button of addButtons) button.disabled = count >= MAX_OBJECTS;
    },
  };
}
