// Floor-plan coordinates use the same X/Z axes and metres as the airport model.
export const desk = [5.68, 7.16];
export const approach = [[6.7, 3.6], desk];
export const admitted = [[4.73, 7.15], [4.73, 12.12]];
export const returned = [[8.75, 5.65], [8.75, 1.25]];
export const boothView = [7.17, 10.3];
export const hallView = [2.3, 1.4];

export const locations = {
  desk: {name: 'Inspector booth 01', position: boothView, target: [6.88, 1.54, 8.45]},
  hall: {name: 'Arrivals hall', position: hallView, target: [.55, 1.57, 9.4]},
  queue: {name: 'Passport queue', position: [-5.5, 3.6], target: [5.9, 1.45, 7.4]},
  supervisor: {name: 'Supervisor booth 02', position: [.5, 10.3], target: [.3, 1.4, 6]},
  closed: {name: 'Closed booth 03', position: [-7.45, 10.3], target: [-6.65, 1.4, 6]}
};

export function createTerminalMap() {
  const canvas = document.getElementById('terminal-map');
  const ctx = canvas.getContext('2d');
  const plan = document.createElement('canvas');
  plan.width = canvas.width;
  plan.height = canvas.height;
  const pen = plan.getContext('2d');
  // Positive Z points toward immigration. Keep both axes at the same scale.
  const X = x => 278 + x * 19;
  const Y = z => 294 - z * 19;
  function area(x, z, width, depth, color) {
    pen.fillStyle = color;
    pen.fillRect(X(x), Y(z + depth), width * 19, depth * 19);
  }
  function label(title, x, z, size = 15) {
    pen.font = '600 ' + size + 'px Arial, sans-serif';
    pen.fillStyle = '#274650';
    pen.fillText(title, X(x), Y(z));
  }
  pen.fillStyle = '#f3f7f5';
  pen.fillRect(0, 0, plan.width, plan.height);
  area(-12, 0, 22.9, 14.7, '#d1ddda');
  area(-11.85, .15, 22.6, 14.4, '#fffef8');
  for (const z of [2.3, 4.7, 6.8]) area(-8, z, 12, .11, '#a8bbb6');
  for (const x of [-9.4, -1.8, 5.7]) area(x, 7.5, 5, 5, '#cfdfda');
  label('03', -6.5, 9.7); label('02', 1.45, 9.7); label('01', 8.6, 9.7);
  label('Arrivals hall', -9.4, .95);
  label('Queue', -7.8, 3.3, 13);
  label('Inspection booths', -9.4, 13.15);
  function dot(position, color, square) {
    const x = X(position[0]), y = Y(position[1]);
    ctx.beginPath();
    if (square) ctx.rect(x - 6, y - 6, 12, 12);
    else ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = 'white'; ctx.lineWidth = 2; ctx.stroke();
  }
  function draw(camera, traveller, route = []) {
    ctx.drawImage(plan, 0, 0);
    if (route.length > 1) {
      ctx.beginPath();
      route.forEach(([x,z], i) => i ? ctx.lineTo(X(x),Y(z)) : ctx.moveTo(X(x),Y(z)));
      ctx.setLineDash([4, 4]); ctx.lineWidth = 3; ctx.strokeStyle = '#b65d2b'; ctx.stroke(); ctx.setLineDash([]);
    }
    if (visit) {
      for (const {position} of Object.values(locations)) {
        const [x,z] = position;
        ctx.beginPath(); ctx.arc(X(x), Y(z), 6, 0, Math.PI * 2);
        ctx.fillStyle = 'white'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#18556a'; ctx.stroke();
      }
    }
    dot(camera, '#18556a', true);
    if (traveller) dot(traveller, '#bd572b', false);
  }
  const viewport = document.getElementById('map-window');
  const zoomIn = document.getElementById('zoom-in'), zoomOut = document.getElementById('zoom-out');
  const fit = document.getElementById('fit-map');
  const destination = document.getElementById('destination');
  let zoom = 1, visit, drag;
  function setZoom(next) {
    const cx = (viewport.scrollLeft + viewport.clientWidth / 2) / canvas.clientWidth;
    const cy = (viewport.scrollTop + viewport.clientHeight / 2) / canvas.clientHeight;
    zoom = next;
    canvas.style.width = (zoom * 100) + '%';
    viewport.scrollTo(cx * canvas.clientWidth - viewport.clientWidth / 2, cy * canvas.clientHeight - viewport.clientHeight / 2);
    zoomIn.disabled = zoom >= 3; zoomOut.disabled = fit.disabled = zoom <= 1;
    document.getElementById('zoom-level').value = Math.round(zoom * 100) + '%';
  }
  zoomIn.onclick = () => setZoom(Math.min(3, zoom + .5));
  zoomOut.onclick = () => setZoom(Math.max(1, zoom - .5));
  fit.onclick = () => setZoom(1);
  setZoom(1);
  zoomIn.parentElement.hidden = false;
  viewport.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = {id: e.pointerId, x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, moved: false};
    viewport.setPointerCapture(e.pointerId);
  });
  viewport.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (zoom > 1 && drag.moved && e.pointerType === 'mouse') viewport.scrollTo(drag.left - dx, drag.top - dy);
  });
  viewport.addEventListener('pointerup', e => {
    if (drag?.id !== e.pointerId) return;
    const tapped = !drag.moved;
    drag = null;
    if (!tapped || !visit) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * canvas.width / rect.width;
    const y = (e.clientY - rect.top) * canvas.height / rect.height;
    for (const [id, {position}] of Object.entries(locations)) {
      if (Math.hypot(x - X(position[0]), y - Y(position[1])) < 21) {
        visit(id);
        break;
      }
    }
  });
  viewport.addEventListener('lostpointercapture', () => { drag = null; });
  function enableVisits(onVisit) {
    visit = onVisit;
    document.querySelector('.viewpoint-key').hidden = false;
    for (const [id, {name}] of Object.entries(locations)) destination.add(new Option(name, id));
    destination.onchange = () => visit(destination.value);
    document.getElementById('destination-label').hidden = false;
  }
  return {canvas, draw, enableVisits};
}
