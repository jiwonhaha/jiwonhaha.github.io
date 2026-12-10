const simulator = document.getElementById('simulator');
const toggle = document.getElementById('fullscreen');
const frame = window.frameElement;
let expanded = false;
let savedScroll = 0;

function nativeElement() {
  return document.fullscreenElement || document.webkitFullscreenElement;
}

function sync() {
  const active = expanded || nativeElement() === simulator;
  simulator.classList.toggle('is-fullscreen', active);
  toggle.textContent = active ? 'Exit full screen' : 'Full screen';
}

function expand(active) {
  if (active) savedScroll = window.scrollY;
  expanded = active;
  document.documentElement.classList.toggle('expanded-demo', active);
  frame?.classList.toggle('expanded-frame', active);
  frame?.ownerDocument.documentElement.classList.toggle('expanded-demo', active);
  sync();
  if (!active) window.scrollTo(0, savedScroll);
}

toggle.addEventListener('click', async () => {
  if (expanded) return expand(false);
  if (nativeElement() === simulator) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    await exit.call(document);
    return;
  }
  const request = simulator.requestFullscreen || simulator.webkitRequestFullscreen;
  if (request && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
    try {
      await request.call(simulator);
      return;
    } catch {
      // Use the full browser viewport when the embedding browser declines the request.
    }
  }
  expand(true);
});
document.addEventListener('fullscreenchange', sync);
document.addEventListener('webkitfullscreenchange', sync);
document.addEventListener('keydown', event => {
  if (expanded && event.key === 'Escape') expand(false);
});
window.addEventListener('pagehide', () => { if (expanded) expand(false); });
toggle.hidden = false;
