import { MAX_HEIGHT, MAX_OBJECTS, MIN_HEIGHT, noteName, orbitStep, pitchFor, STEPS } from './spatial.js';

const byId = id => document.getElementById(id);

export function bindUI(actions) {
  const controls = {
    ambient: byId('ambient'), performance: byId('performance'), sequence: byId('sequence'),
    arrange: byId('arrange'), touch: byId('touch'), pluck: byId('pluck'),
    pitch: byId('pitch'), step: byId('step'), selection: byId('selection'),
    height: byId('height'), size: byId('size'), rotation: byId('rotation'),
    audio: byId('audio'), fusionName: byId('fusion-name'), inspector: byId('inspector'),
    count: byId('count'), hint: byId('hint'),
  };
  const addButtons = [...document.querySelectorAll('[data-type]')];
  for (const button of addButtons) button.onclick = () => actions.add(button.dataset.type);
  for (const mode of ['ambient', 'performance']) controls[mode].onclick = () => actions.mode(mode);
  for (const tool of ['arrange', 'touch', 'pluck']) controls[tool].onclick = () => actions.tool(tool);
  controls.audio.onclick = actions.audio;
  controls.sequence.onclick = actions.sequence;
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
  byId('tempo').oninput = event => {
    const bpm = Number(event.target.value);
    byId('bpm').textContent = `${bpm} BPM`;
    actions.tempo(bpm);
  };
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
    state(mode, tool, sequence, audio) {
      for (const key of ['ambient', 'performance']) controls[key].setAttribute('aria-pressed', mode === key);
      for (const key of ['arrange', 'touch', 'pluck']) controls[key].setAttribute('aria-pressed', tool === key);
      for (const key of ['touch', 'pluck', 'sequence']) controls[key].hidden = mode === 'ambient';
      controls.sequence.setAttribute('aria-pressed', sequence);
      controls.sequence.textContent = sequence ? 'Stop sequencer' : 'Start sequencer';
      controls.audio.textContent = audio ? 'Mute sound' : 'Enable sound';
      controls.audio.setAttribute('aria-pressed', audio);
      controls.hint.textContent = {
        arrange: 'Drag to move · Shift + drag to lift · Right-drag to orbit · Scroll to zoom',
        touch: 'Click a shape to play it · Right-drag to orbit · Esc to arrange',
        pluck: 'Sweep across a shape without pressing · Right-drag to orbit · Esc to arrange',
      }[tool];
    },
    inspect(object, tool) {
      controls.inspector.hidden = !object || tool !== 'arrange';
      if (!object) return;
      controls.selection.textContent = `${object.instrument.name} · ${object.instrument.sound}`;
      controls.pitch.textContent = object.type === 'drum' && object.position.y >= 2.35 ? 'Noise hit' : noteName(pitchFor(object));
      controls.step.textContent = `Step ${orbitStep(object) + 1} of ${STEPS}`;
      controls.height.value = object.position.y;
      controls.size.value = object.size;
      controls.rotation.value = object.rotation;
    },
    fusion(name) {
      const text = name ?? '';
      if (controls.fusionName.textContent === text) return;
      controls.fusionName.textContent = text;
      controls.fusionName.hidden = !name;
    },
    count(count) {
      controls.count.textContent = `${count} ${count === 1 ? 'object' : 'objects'}`;
      for (const button of addButtons) button.disabled = count >= MAX_OBJECTS;
    },
  };
}
