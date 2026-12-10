// Floor-plan coordinates use the same X/Z axes and metres as the airport model.
export const desk = [5.68, 7.16];
export const approach = [[6.7, 3.6], desk];
export const admitted = [[4.73, 7.15], [4.73, 12.12]];
export const returned = [[8.75, 5.65], [8.75, 1.25]];
export const boothView = [7.17, 10.3];
export const hallView = [2.3, 1.4];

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
  label('03', -7.7, 9.7); label('02', -.1, 9.7); label('01', 8.6, 9.7);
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
    dot(camera, '#18556a', true);
    if (traveller) dot(traveller, '#bd572b', false);
  }
  return {canvas, draw};
}
