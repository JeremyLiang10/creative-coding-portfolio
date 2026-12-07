import { HandCamera } from './hand-camera.js';
import { bindHandInput, cameraFrame } from './hand-input.js';
import { createHandWireframe } from './hand-wireframe.js';

export function bindHandControls(stage, actions, picker) {
  const button = document.getElementById('hands');
  const status = document.getElementById('hand-status');
  const cursor = document.getElementById('hand-cursor');
  const preview = document.getElementById('hand-preview');
  const feed = document.getElementById('hand-feed');
  const markers = [...feed.querySelectorAll('.hand-preview-dot')];
  const count = document.getElementById('hand-count');
  const range = document.getElementById('hand-range');
  range.style.inset = `${cameraFrame.insetY * 100}% ${cameraFrame.insetX * 100}%`;
  const camera = new HandCamera();
  const wireframe = createHandWireframe(document.getElementById('hand-wireframe'));

  function setState(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  function placeMarker(marker, point, phase) {
    marker.style.left = `${point.x * 100}%`;
    marker.style.top = `${point.y * 100}%`;
    marker.dataset.phase = phase;
  }

  function showDetections(tracks) {
    const label = `${tracks.length} ${tracks.length === 1 ? 'hand' : 'hands'}`;
    if (count.textContent !== label) count.textContent = label;
    markers.forEach((marker, i) => {
      const track = tracks[i];
      marker.hidden = !track;
      marker.dataset.track = track?.id ?? '';
      if (track) placeMarker(marker, track.tip, track.pinching ? 'held' : 'point');
    });
  }

  const control = bindHandInput(stage, actions, picker, {
    state: setState,
    detections: showDetections,
    hands: wireframe.draw,
    showHands: () => wireframe.enabled,
    cursor(position, phase, trackedPoint, trackId) {
      cursor.hidden = !position;
      const marker = trackedPoint && markers.find(marker => marker.dataset.track === String(trackId));
      if (marker) placeMarker(marker, trackedPoint, phase);
      if (!position) return;
      cursor.style.transform = `translate(${position.x}px, ${position.y}px) translate(-50%, -50%)`;
      cursor.dataset.phase = phase;
    },
  });

  function stop() {
    camera.stop();
    control.reset();
    button.setAttribute('aria-pressed', 'false');
    preview.open = false;
    preview.hidden = true;
    preview.querySelector('video')?.remove();
    count.textContent = '';
    for (const marker of markers) marker.hidden = true;
    status.hidden = true;
  }

  function failed(cause) {
    stop();
    const message = {
      NotAllowedError: 'Camera permission is off. Allow it in the browser and try again.',
      NotFoundError: 'No camera found.',
      NotReadableError: 'The camera is unavailable. Close other apps using it and try again.',
    }[cause.name] ?? cause.message ?? 'Hand tracking could not start.';
    status.hidden = false;
    setState(message);
    console.warn(cause);
  }

  button.onclick = async () => {
    if (camera.active) {
      stop();
      return;
    }
    button.disabled = true;
    status.hidden = false;
    let receivedFrame = false;
    setState('Waiting for camera permission…');
    try {
      await camera.start((results, now) => {
        if (!receivedFrame) {
          receivedFrame = true;
          setState('Show an open hand to the camera.');
        }
        const video = camera.video;
        control.read(results, now, video.videoWidth / video.videoHeight);
      }, failed, cause => {
        console.warn('Hand interaction failed:', cause);
        setState('A gesture could not finish · Hand tracking is still on.');
      });
      if (!camera.active) return;
      button.setAttribute('aria-pressed', 'true');
      const video = camera.video;
      video.setAttribute('aria-label', 'Mirrored camera preview');
      feed.prepend(video);
      preview.hidden = false;
      preview.open = true;
      if (!receivedFrame) setState('Loading hand tracking…');
    } catch (cause) {
      failed(cause);
    } finally {
      button.disabled = false;
    }
  };
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) control.reset();
  });
  return Object.assign(control, {
    setFirstPerson(active) { wireframe.setEnabled(active); },
  });
}
