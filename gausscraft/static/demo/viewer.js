// GaussCraft LEGO mesh preview. See LICENSE.md in this directory.
// Face centers, tangent frames and scales follow GaussCraft's
// scene/mesh_gaussian_model.py and utils/graphics_utils.py at 72b24e5.
(() => {
  const canvas = document.getElementById('demo-canvas');
  const status = document.getElementById('demo-status');
  const controls = document.querySelector('.demo-controls');
  const slider = document.getElementById('demo-pose');
  const mode = document.getElementById('demo-mode');
  const percent = document.getElementById('demo-percent');
  const reset = document.getElementById('demo-reset');
  const initialYaw = 0.85;
  const initialPitch = 0.42;
  let yaw = initialYaw;
  let pitch = initialPitch;
  let drag = null;
  let draw = null;
  let frame = 0;
  let sceneData;

  const vertexSource = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 restA;
    layout(location=1) in vec3 editA;
    layout(location=2) in vec3 colorA;
    layout(location=3) in vec3 restB;
    layout(location=4) in vec3 editB;
    layout(location=5) in vec3 colorB;
    layout(location=6) in vec3 restC;
    layout(location=7) in vec3 editC;
    layout(location=8) in vec3 colorC;
    uniform float pose, aspect, yaw, pitch;
    uniform bool splats;
    out vec3 color;
    out vec2 disk;
    void main() {
      vec3 a = 2.0 * mix(restA, editA, pose);
      vec3 b = 2.0 * mix(restB, editB, pose);
      vec3 c = 2.0 * mix(restC, editC, pose);
      vec3 position;
      disk = vec2(0);
      if (splats) {
        vec3 edge = b - a;
        vec3 tangent = edge / max(length(edge), 1e-8);
        vec3 normal = cross(tangent, c - a);
        vec3 bitangent = cross(tangent, normal / max(length(normal), 1e-8));
        float scale = 0.5 * (length(edge) + abs(dot(bitangent, c - a)));
        disk = vec2((gl_VertexID & 1) * 2 - 1, (gl_VertexID / 2) * 2 - 1);
        position = (a + b + c) / 3.0 + scale * (disk.x * tangent + disk.y * bitangent);
        color = (colorA + colorB + colorC) / 3.0;
      } else {
        position = gl_VertexID == 0 ? a : (gl_VertexID == 1 ? b : c);
        color = gl_VertexID == 0 ? colorA : (gl_VertexID == 1 ? colorB : colorC);
      }
      vec3 target = position - vec3(0.0, 0.08, 0.02);
      vec3 right = vec3(cos(yaw), sin(yaw), 0);
      vec3 toward = vec3(sin(yaw) * cos(pitch), -cos(yaw) * cos(pitch), sin(pitch));
      vec3 up = cross(toward, right);
      float depth = 4.0 - dot(target, toward);
      float focal = min(2.55, 2.3 * aspect);
      gl_Position = vec4(dot(target, right) * focal / aspect, dot(target, up) * focal,
                         1.25 * depth - 2.25, depth);
    }`;
  const fragmentSource = `#version 300 es
    precision highp float;
    uniform bool splats;
    in vec3 color;
    in vec2 disk;
    out vec4 pixel;
    void main() {
      float radius2 = dot(disk, disk);
      if (splats && radius2 >= 1.0) discard;
      float coverage = splats ? exp(-2.0 * radius2) : 1.0;
      pixel = vec4(color, coverage);
    }`;

  // GCL1 stores two signed-normalized XYZ triples and RGB per vertex,
  // padded to 16 bytes, followed by little-endian uint16 triangle indices.
  function unpack(buffer) {
    const header = new DataView(buffer);
    const vertexCount = header.getUint32(4, true);
    const faceCount = header.getUint32(8, true);
    if (header.getUint32(0) !== 0x47434c31 ||
        buffer.byteLength !== 12 + vertexCount * 16 + faceCount * 6) {
      throw new Error('Invalid LEGO mesh');
    }
    const vertices = new Uint8Array(buffer, 12, vertexCount * 16);
    const indices = new Uint16Array(buffer, 12 + vertices.length);
    const triangles = new Uint8Array(indices.length * 16);
    indices.forEach((index, corner) => {
      triangles.set(vertices.subarray(index * 16, index * 16 + 16), corner * 16);
    });
    return {triangles, faceCount};
  }

  function renderer(gl, data) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniforms = {};
    for (const name of ['pose', 'aspect', 'yaw', 'pitch', 'splats']) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data.triangles, gl.STATIC_DRAW);
    for (let corner = 0; corner < 3; corner++) {
      for (const [field, offset, type] of [[0, 0, gl.SHORT], [1, 6, gl.SHORT], [2, 12, gl.UNSIGNED_BYTE]]) {
        const location = corner * 3 + field;
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 3, type, true, 48, corner * 16 + offset);
        gl.vertexAttribDivisor(location, 1);
      }
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.clearColor(245 / 255, 247 / 255, 248 / 255, 1);
    return () => {
      const dpr = Math.min(window.devicePixelRatio, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(uniforms.pose, slider.valueAsNumber / 100);
      gl.uniform1f(uniforms.aspect, width / height);
      gl.uniform1f(uniforms.yaw, yaw);
      gl.uniform1f(uniforms.pitch, pitch);
      const splats = mode.value === 'splats';
      gl.uniform1i(uniforms.splats, splats);
      gl.drawArraysInstanced(splats ? gl.TRIANGLE_STRIP : gl.TRIANGLES, 0, splats ? 4 : 3, data.faceCount);
    };
  }

  function requestDraw() {
    if (draw && !frame) frame = requestAnimationFrame(() => { frame = 0; draw?.(); });
  }
  function orbit(dx, dy) {
    yaw -= dx;
    pitch = Math.min(1.45, Math.max(-1.45, pitch + dy));
    requestDraw();
  }
  slider.addEventListener('input', () => { percent.value = slider.value + '%'; requestDraw(); });
  mode.addEventListener('change', requestDraw);
  reset.addEventListener('click', () => {
    yaw = initialYaw;
    pitch = initialPitch;
    slider.value = 0;
    percent.value = '0%';
    mode.value = 'mesh';
    requestDraw();
  });
  canvas.addEventListener('pointerdown', event => {
    if (!draw || !event.isPrimary || event.button !== 0) return;
    drag = {x: event.clientX, y: event.clientY};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag || !canvas.hasPointerCapture(event.pointerId)) return;
    orbit((event.clientX - drag.x) * .009, (event.clientY - drag.y) * .009);
    drag = {x: event.clientX, y: event.clientY};
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });
  canvas.addEventListener('keydown', event => {
    const step = {ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12]}[event.key];
    if (draw && step) { event.preventDefault(); orbit(...step); }
  });
  new ResizeObserver(requestDraw).observe(canvas);

  function unavailable(message) {
    draw = null;
    controls.disabled = true;
    status.replaceChildren(message + ' ');
    const link = document.createElement('a');
    link.href = '#results';
    link.textContent = 'View the rendered results.';
    status.append(link);
    status.hidden = false;
  }
  async function start() {
    const gl = canvas.getContext('webgl2', {alpha: false, antialias: true});
    if (!gl) return unavailable('The interactive viewer requires WebGL 2.');
    try {
      if (!sceneData) {
        const response = await fetch('./static/demo/lego.bin');
        if (!response.ok) throw new Error('Mesh download failed');
        sceneData = unpack(await response.arrayBuffer());
      }
      if (gl.isContextLost()) return;
      draw = renderer(gl, sceneData);
      draw();
      status.hidden = true;
      controls.disabled = false;
    } catch (error) {
      console.error(error);
      unavailable('The LEGO preview could not load.');
    }
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    unavailable('The 3D graphics context was interrupted.');
  });
  canvas.addEventListener('webglcontextrestored', start);
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); start(); }
  }, {rootMargin: '400px'});
  observer.observe(canvas);
})();
