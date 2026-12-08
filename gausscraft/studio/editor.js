import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js';
import {MTLLoader} from 'three/addons/loaders/MTLLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {FaceGaussians} from './face-gaussians.js';

const find = id => document.getElementById(id);
const canvas = find('viewport');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xeef2f2);
const clay = new THREE.MeshStandardMaterial({
  color: 0xb5bdc2, roughness: .94, flatShading: true, side: THREE.DoubleSide
});
scene.add(new THREE.HemisphereLight(0xffffff, 0x78828a, 1.45));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
keyLight.position.set(3, 6, 4);
scene.add(keyLight);
const camera = new THREE.PerspectiveCamera(40, 1, .01, 100);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let renderer, controls, model, original, gaussians, extent, stroke;
const history = [];

function render() {
  if (!renderer || !model) return;
  if (gaussians.object.parent === scene) gaussians.prepare(camera, renderer);
  renderer.render(scene, camera);
}

function resize() {
  const {clientWidth: w, clientHeight: h} = canvas;
  if (!renderer || !w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  render();
}

export function prepareEditor() {
  if (renderer) return;
  try {
    renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  } catch {
    throw new Error('This editor needs WebGL 2. Enable graphics acceleration or use a browser with WebGL 2 support.');
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  controls = new OrbitControls(camera, canvas);
  controls.addEventListener('change', render);
  new ResizeObserver(resize).observe(canvas);
}

function disposeModel(group) {
  const materials = new Set();
  group.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const mat of [].concat(mesh.material)) materials.add(mat);
  });
  for (const mat of materials) {
    mat.map?.dispose();
    mat.dispose();
  }
}

export async function loadScene(base, files, openingDirection = [.8, .45, 1]) {
  const [group, library, data] = await Promise.all([
    new OBJLoader().setPath(base).loadAsync(files.obj),
    new MTLLoader().setPath(base).loadAsync(files.mtl),
    new THREE.FileLoader().setPath(base).setResponseType('arraybuffer').loadAsync(files.gaussians)
  ]);
  const materials = new Map();
  for (const [name, info] of Object.entries(library.materialsInfo)) {
    if (!info.map_kd) continue;
    const map = await new THREE.TextureLoader().setPath(base).loadAsync(info.map_kd);
    map.colorSpace = THREE.SRGBColorSpace;
    materials.set(name, new THREE.MeshBasicMaterial({name, map, side: THREE.DoubleSide}));
  }
  group.traverse(mesh => {
    if (!mesh.isMesh) return;
    const replace = material => {
      const textured = materials.get(material.name);
      if (!textured) throw new Error('The reconstruction is missing a photo texture.');
      material.dispose();
      return textured;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(replace) : replace(mesh.material);
  });
  // Some static hosts decode .gz responses using Content-Encoding.
  let buffer = data;
  if (files.gaussians.endsWith('.gz') && new Uint8Array(data)[0] === 0x1f) {
    const unpacked = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(unpacked).arrayBuffer();
  }
  const fitted = new FaceGaussians(buffer, renderer.capabilities.maxTextureSize);
  fitted.bindPose(group);
  if (model) {
    scene.remove(model, gaussians.object);
    gaussians.dispose();
    original.traverse(mesh => { if (mesh.isMesh) mesh.geometry.dispose(); });
    disposeModel(model);
  }
  model = group;
  gaussians = fitted;
  model.name = 'Reconstructed scene';
  // Preserve the rest pose for comparison after brush edits.
  original = model.clone();
  original.traverse(mesh => { if (mesh.isMesh) mesh.geometry = mesh.geometry.clone(); });
  history.length = 0;
  stroke = null;
  find('show-mesh').checked = true;
  find('inspect-splats').checked = false;
  find('undo').disabled = true;
  document.querySelector('[name="tool"][value="orbit"]').checked = true;
  find('editor').hidden = false;
  const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
  gaussians.setCaptureCenter(sphere.center);
  extent = sphere.radius * 2;
  resize();
  const fov = THREE.MathUtils.degToRad(camera.fov);
  const toward = gaussians.captures[0]?.direction || new THREE.Vector3(...openingDirection).normalize();
  camera.up.set(0, 1, 0);
  if (Math.abs(toward.y) > .99) camera.up.set(0, 0, 1);
  const right = new THREE.Vector3().crossVectors(camera.up, toward).normalize();
  const up = new THREE.Vector3().crossVectors(toward, right);
  const relative = new THREE.Vector3();
  const tanHalfFov = Math.tan(fov / 2);
  let distance = 0;
  // Frame the actual silhouette, including depth, at the starting angle.
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; ++i) {
      relative.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).sub(sphere.center);
      const projected = Math.max(Math.abs(relative.dot(right)) / camera.aspect, Math.abs(relative.dot(up)));
      distance = Math.max(distance, relative.dot(toward) + 1.15 * projected / tanHalfFov);
    }
  });
  camera.near = extent / 1000;
  camera.far = extent * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(toward, distance);
  controls.minDistance = extent * .04;
  controls.maxDistance = extent * 20;
  controls.update();
  setPreview(true);
}

function aim(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
  raycaster.setFromCamera(pointer, camera);
}

function refresh(mesh) {
  const geometry = mesh.geometry;
  geometry.attributes.position.needsUpdate = true;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}

function applyStroke(edit, offset) {
  for (const {mesh, vertices} of edit.patches) {
    const pos = mesh.geometry.attributes.position;
    for (const [i, x, y, z, weight] of vertices) {
      pos.setXYZ(i, x + offset.x * weight, y + offset.y * weight, z + offset.z * weight);
    }
    refresh(mesh);
  }
  if (gaussians.object.parent === scene) gaussians.bindPose(model);
  render();
}

canvas.addEventListener('pointerdown', event => {
  if (!model || controls.enabled || !event.isPrimary || event.button !== 0) return;
  aim(event);
  const hit = raycaster.intersectObject(model, true)[0];
  if (!hit) return;
  const radius = extent * Number(find('radius').value) / 100;
  const patches = [];
  const point = new THREE.Vector3();
  // OBJ meshes share the reconstruction coordinate system. Include coincident
  // vertices across face and UV seams so the texture stays joined during edits.
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    const vertices = [];
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i);
      const t = point.distanceTo(hit.point) / radius;
      if (t < 1) vertices.push([i, point.x, point.y, point.z, (1 - t) ** 2 * (1 + 2 * t)]);
    }
    if (vertices.length) patches.push({mesh, vertices});
  });
  if (!patches.length) {
    find('help').textContent = 'Increase the brush radius to reach vertices around this point.';
    return;
  }
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(point), hit.point);
  stroke = {patches, plane, start: hit.point, id: event.pointerId, changed: false};
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (!stroke || event.pointerId !== stroke.id) return;
  aim(event);
  const dest = raycaster.ray.intersectPlane(stroke.plane, new THREE.Vector3());
  if (!dest) return;
  const offset = dest.sub(stroke.start);
  applyStroke(stroke, offset);
  stroke.changed = offset.lengthSq() > 0;
});

function finishStroke(event) {
  if (!stroke || event.pointerId !== stroke.id) return;
  if (stroke.changed) {
    for (const {mesh} of stroke.patches) mesh.geometry.computeVertexNormals();
    history.push(stroke);
    if (history.length > 12) history.shift();
    find('undo').disabled = false;
  }
  stroke = null;
}
canvas.addEventListener('pointerup', finishStroke);
canvas.addEventListener('pointercancel', finishStroke);
canvas.addEventListener('lostpointercapture', finishStroke);

find('undo').addEventListener('click', () => {
  const previous = history.pop();
  if (previous) {
    applyStroke(previous, new THREE.Vector3());
    for (const {mesh} of previous.patches) mesh.geometry.computeVertexNormals();
  }
  find('undo').disabled = !history.length;
});

function updateControls() {
  const previewing = !find('compare').hidden;
  controls.enabled = previewing || document.querySelector('[name="tool"]:checked').value === 'orbit';
  canvas.style.cursor = controls.enabled ? 'grab' : 'crosshair';
  if (previewing) {
    const source = gaussians.views ? 'Appearance fitted from ' + gaussians.views + ' camera views.' :
      'Appearance sampled from the photo texture because registered camera views were unavailable.';
    find('help').textContent = gaussians.count.toLocaleString() + ' face-bound Gaussians. ' + source + ' Drag to orbit.';
  } else {
    find('help').textContent = controls.enabled ? 'Drag to orbit. Select Deform to edit the mesh.' :
      'Drag the surface to move its bound Gaussians. Adjust the brush radius to change the affected area.';
  }
}

function showReconstruction() {
  const previewing = !find('compare').hidden;
  const comparing = previewing && find('show-original').checked;
  const editingMesh = !previewing && find('show-mesh').checked;
  scene.remove(model, gaussians.object);
  scene.overrideMaterial = editingMesh ? clay : null;
  if (!editingMesh) {
    gaussians.bindPose(comparing ? original : model);
    gaussians.object.material.uniforms.footprint.value = previewing && find('inspect-splats').checked ? .35 : 1;
    scene.add(gaussians.object);
  } else {
    scene.add(model);
  }
  find('scene-heading').textContent = previewing
    ? (comparing ? 'Original Gaussian reconstruction' : 'Gaussian reconstruction') : 'Edit mesh';
  render();
}

function setPreview(previewing) {
  find('preview').hidden = previewing;
  find('resume').hidden = !previewing;
  find('edit-tools').hidden = previewing;
  find('compare').hidden = !previewing;
  find('save-gaussians').hidden = !previewing;
  find('save').hidden = previewing;
  find('show-original').checked = false;
  updateControls();
  showReconstruction();
}
find('preview').addEventListener('click', () => setPreview(true));
find('resume').addEventListener('click', () => {
  document.querySelector('[name="tool"][value="deform"]').checked = true;
  setPreview(false);
});
find('show-original').addEventListener('change', showReconstruction);
find('show-mesh').addEventListener('change', showReconstruction);
find('inspect-splats').addEventListener('change', showReconstruction);
for (const tool of document.querySelectorAll('[name="tool"]')) tool.addEventListener('change', updateControls);
find('radius').addEventListener('input', event => { find('radius-value').value = event.target.value + '%'; });

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

find('save-gaussians').addEventListener('click', () => {
  try {
    gaussians.bindPose(model);
    download(gaussians.toPly(), 'edited-gaussians.ply');
  } finally {
    showReconstruction();
  }
});

find('save').addEventListener('click', async () => {
  find('save').disabled = true;
  try {
    const data = await new GLTFExporter().parseAsync(model, {binary: true});
    download(new Blob([data], {type: 'model/gltf-binary'}), 'edited-scene.glb');
  } catch (error) {
    find('status').textContent = 'Export failed. ' + error.message;
  } finally {
    find('save').disabled = false;
  }
});
