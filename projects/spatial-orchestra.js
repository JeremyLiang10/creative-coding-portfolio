const stage = document.querySelector('#orchestra-stage');
const button = stage.querySelector('button');
const frame = stage.querySelector('iframe');

function syncButton() {
  const expanded = document.fullscreenElement === stage || stage.classList.contains('is-expanded');
  button.textContent = expanded ? 'Exit fullscreen ↙' : 'Fullscreen ↗';
}

function setExpanded(expanded) {
  stage.classList.toggle('is-expanded', expanded);
  document.documentElement.classList.toggle('orchestra-expanded', expanded);
  syncButton();
}

button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    if (stage.classList.contains('is-expanded')) {
      setExpanded(false);
    } else if (document.fullscreenElement === stage) {
      await document.exitFullscreen();
    } else {
      try {
        if (document.fullscreenEnabled) await stage.requestFullscreen();
        else setExpanded(true);
      } catch {
        setExpanded(true);
      }
    }
  } finally {
    button.disabled = false;
    syncButton();
  }
});

function escapeExpanded(event) {
  if (event.key !== 'Escape' || !stage.classList.contains('is-expanded')) return;
  setExpanded(false);
  button.focus();
}

document.addEventListener('fullscreenchange', syncButton);
document.addEventListener('keydown', escapeExpanded);
function bindFrameEscape() {
  frame.contentDocument?.addEventListener('keydown', escapeExpanded);
}
frame.addEventListener('load', bindFrameEscape);
bindFrameEscape();
button.hidden = false;
