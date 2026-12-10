import * as THREE from 'three';
import {OBJLoader} from '../../gausscraft/studio/vendor/three/examples/jsm/loaders/OBJLoader.js';

import {createTraveller} from './traveller.js';
import {locations, boothView} from './terminal-map.js';

const $ = id => document.getElementById(id);
const materials = {
  'Material.001': '#394452', DefaultMaterial: '#b9d2db', 'Material.006': '#a4b8c2',
  'Material.002': '#354454', 'Material.003': '#b8a38d', 'Material.004': '#a9e1e1',
  'Material.005': '#626f77', 'Material.010': '#77aa68', 'Material.011': '#b65f5c'
};

export async function createAirport(act, terminalMap) {
  const airport = await new OBJLoader().loadAsync('assets/airport.obj');
  const renderer = new THREE.WebGLRenderer({antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.xr.enabled = true;
  const world = new THREE.Scene();
  world.background = new THREE.Color('#d0e1e8');
  world.add(new THREE.HemisphereLight(0xffffff, 0xb3bac6, 1.9));
  const sun = new THREE.DirectionalLight(0xfff5df, 1.9);
  sun.position.set(4, 8, -1);
  world.add(sun);

  const loader = new THREE.TextureLoader();
  const posters = ['Material', 'Material.007', 'Material.008', 'Material.009'];
  const surface = color => new THREE.MeshStandardMaterial({color, roughness: .75});
  airport.traverse(obj => {
    if (!obj.isMesh) return;
    const name = obj.material.name;
    const material = surface(materials[name] || '#ffffff');
    const poster = posters.indexOf(name);
    if (poster >= 0) {
      material.map = loader.load('assets/poster-' + (poster + 1) + '.jpg');
      material.map.colorSpace = THREE.SRGBColorSpace;
    }
    if (name === 'Material.004') {
      material.transparent = true;
      material.opacity = .19;
      material.depthWrite = false;
    }
    obj.material = material;
  });
  world.add(airport);
  function mesh(geometry, material, x, y, z) {
    const obj = new THREE.Mesh(geometry, material);
    obj.position.set(x,y,z);
    world.add(obj);
    return obj;
  }
  const box = (w, h, d, color, x, y, z) => mesh(new THREE.BoxGeometry(w,h,d), surface(color), x,y,z);
  box(23.8,.09,21.6,'#d5d9dc',-.6,3.24,4.2);
  for (const z of [1.8,5.5,9.2]) for (const x of [-7,0,7]) {
    mesh(new THREE.BoxGeometry(1.6,.025,.28), new THREE.MeshBasicMaterial({color:'#fffbeb'}), x,3.17,z);
  }
  for (const z of [2.3,4.7,6.8]) {
    for (let x=-8; x<=4; x+=3) {
      mesh(new THREE.CylinderGeometry(.05,.06,.86,12),surface('#697785'),x,.62,z);
      mesh(new THREE.CylinderGeometry(.20,.22,.05,16),surface('#65717d'),x,.21,z);
      if (x<4) box(3,.09,.02,'#293949',x+1.5,.94,z);
    }
  }

  function label(text, width, x, y, z) {
    const c = document.createElement('canvas');
    c.width=768; c.height=100;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#203a53'; ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='white'; ctx.font='600 46px Arial'; ctx.textAlign='center';
    ctx.fillText(text,c.width/2,66);
    const texture=new THREE.CanvasTexture(c);
    texture.colorSpace=THREE.SRGBColorSpace;
    const sign=mesh(new THREE.PlaneGeometry(width,width*100/768),new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide}),x,y,z);
    return sign;
  }
  const apron = loader.load('assets/apron.jpg');
  apron.colorSpace = THREE.SRGBColorSpace;
  const windowMaterial = new THREE.MeshBasicMaterial({map: apron});
  mesh(new THREE.PlaneGeometry(16, 2.55), windowMaterial, -2.4, 1.72, -.13);
  mesh(new THREE.PlaneGeometry(12, 2.6), windowMaterial, 10.87, 1.72, 1.9).rotation.y = -Math.PI / 2;
  label('ARRIVALS   /   PASSPORT CONTROL',5,6.8,2.78,.02);
  for (const [x, text] of [[7.1,'01   INSPECTOR'],[-.5,'02   SUPERVISOR'],[-8.15,'03   CLOSED']]) {
    label(text,2.6,x,2.91,7.40).rotation.y=Math.PI;
  }
  box(2.8,.13,1.2,'#aa9780',7.05,.95,8.27);
  box(.42,.06,.34,'#283e48',7.76,1.05,8.75);
  const traveller = createTraveller();
  world.add(traveller.person);
  const paper = surface('#d4cbb6'), coverFace = surface('#ffffff');
  const passport = new THREE.Mesh(new THREE.BoxGeometry(.17, .24, .02),
    [paper, paper, paper, paper, coverFace, coverFace]);
  const covers = new Map();
  function placePassport(phase, profile) {
    passport.visible = Boolean(profile);
    if (!profile) return;
    if (!covers.has(profile.cover)) {
      const texture = loader.load(profile.cover);
      texture.colorSpace = THREE.SRGBColorSpace;
      covers.set(profile.cover, texture);
    }
    coverFace.map = covers.get(profile.cover);
    coverFace.needsUpdate = true;
    if (phase === 'received' || phase === 'record') {
      world.add(passport);
      passport.rotation.set(-Math.PI / 2, 0, .08);
      if (phase === 'record') passport.position.set(7.76, 1.091, 8.75);
      else passport.position.set(6.49, 1.026, 8.65);
    } else {
      traveller.passportGrip.add(passport);
      passport.position.set(0, 0, 0);
      passport.rotation.set(phase === 'interview' ? 1.0 : 0, 0, -.08);
    }
  }
  const mapTexture = new THREE.CanvasTexture(terminalMap.canvas);
  mapTexture.colorSpace = THREE.SRGBColorSpace;
  mapTexture.generateMipmaps = false;
  mapTexture.minFilter = THREE.LinearFilter;
  const vrMap = mesh(new THREE.PlaneGeometry(1.30, 1.30*308/530),
    new THREE.MeshBasicMaterial({map: mapTexture}), 8.55, 1.71, 8.78);
  vrMap.rotation.y = -.5;
  vrMap.visible = false;

  const panel=document.createElement('canvas');
  panel.width=960; panel.height=720;
  const ctx=panel.getContext('2d');
  const screenMap=new THREE.CanvasTexture(panel);
  screenMap.colorSpace=THREE.SRGBColorSpace;
  screenMap.minFilter=THREE.LinearFilter;
  const px=7.28, py=1.565, pz=8.49;
  box(1.44,1.085,.045,'#293945',px,py,pz-.028);
  box(.17,.31,.12,'#53616a',px,1.065,pz-.10);
  const screen=mesh(new THREE.PlaneGeometry(1.40,1.05),new THREE.MeshBasicMaterial({map:screenMap}),px,py,pz);
  let hitZones=[], current;
  function wrapped(text, x, y, width, step) {
    let line='';
    for (const word of text.split(' ')) {
      const next=line ? line+' '+word : word;
      if (line && ctx.measureText(next).width>width) {
        ctx.fillText(line,x,y); line=word; y+=step;
      } else line=next;
    }
    ctx.fillText(line,x,y);
    return y+step;
  }

  function update(view) {
    current=view;
    ctx.fillStyle='#102936'; ctx.fillRect(0,0,960,720);
    ctx.fillStyle='#acd9db'; ctx.font='600 28px Arial'; ctx.fillText(view.progress.toUpperCase(),44,60);
    ctx.fillStyle='white'; ctx.font='bold 49px Arial'; ctx.fillText(view.title,44,138);
    ctx.font='32px Arial'; ctx.fillStyle='#f0f5f6';
    let y=wrapped(view.text,44,208,872,42)+16;
    for (const [key,val] of view.fields || []) {
      ctx.fillStyle='#b3d1da'; ctx.font='28px Arial'; ctx.fillText(key,44,y);
      ctx.fillStyle='white'; ctx.font='600 28px Arial'; ctx.fillText(val,320,y); y+=42;
    }
    hitZones=view.actions.map(([key,title],i)=>{
      const w=view.actions.length===2 ? 412 : 872, x=44+i*456;
      ctx.fillStyle=i===0?'#c4e5d2':'#e2e8ee'; ctx.fillRect(x,582,w,86);
      ctx.fillStyle='#172d38'; ctx.font='bold 32px Arial'; ctx.fillText(title,x+22,636);
      return {key,x,y:582,w,h:86};
    });
    screenMap.needsUpdate=true;
    traveller.update(view);
    placePassport(view.phase, view.profile);
    drawMap();
  }

  const rig=new THREE.Group();
  world.add(rig);
  const camera=new THREE.PerspectiveCamera(57,1,.035,80);
  rig.add(camera);
  let locationId = 'desk';
  function drawMap() {
    const actor = traveller.person;
    const cameraLocation = renderer.xr.isPresenting ? boothView : locations[locationId].position;
    terminalMap.draw(cameraLocation, actor.visible ? [actor.position.x, actor.position.z] : null, traveller.route);
    if (current?.phase === 'arrival') {
      const status = traveller.walking ? 'The next traveller is coming to booth 01.' : 'The traveller is at booth 01.';
      if ($('map-status').textContent !== status) $('map-status').textContent = status;
    }
    if (vrMap.visible) mapTexture.needsUpdate = true;
  }
  function viewpoint() {
    const {position, name, target} = locations[locationId];
    camera.position.set(position[0], locationId === 'desk' ? 1.85 : 1.95, position[1]);
    camera.lookAt(...target);
    drawMap();
    $('view-name').textContent = name;
    $('destination').value = locationId;
    $('view-toggle').textContent = locationId === 'desk' ? 'View arrivals hall' : 'Return to desk';
  }
  function visit(id) {
    if (renderer.xr.isPresenting) return;
    locationId = id;
    viewpoint();
  }
  terminalMap.enableVisits(visit);
  viewpoint();
  $('view-toggle').hidden=false;
  $('view-toggle').onclick = () => visit(locationId === 'desk' ? 'hall' : 'desk');
  const viewport=$('viewport');
  viewport.append(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '3D airport. Drag or use arrow keys to look around. Press Home to reset the view.');
  let gesture;
  let dragged = false;
  const angles = new THREE.Euler(0, 0, 0, 'YXZ');
  function look(yaw, pitch) {
    angles.setFromQuaternion(camera.quaternion, 'YXZ');
    angles.y += yaw;
    angles.x = THREE.MathUtils.clamp(angles.x + pitch, -1.35, 1.35);
    camera.quaternion.setFromEuler(angles);
  }
  canvas.addEventListener('pointerdown', event => {
    if (renderer.xr.isPresenting || !event.isPrimary || event.button !== 0) return;
    dragged = false;
    gesture = {id: event.pointerId, x: event.clientX, y: event.clientY};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!gesture || gesture.id !== event.pointerId || renderer.xr.isPresenting) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    dragged = true;
    look(dx * .005, dy * .005);
    gesture.x = event.clientX;
    gesture.y = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', () => { gesture = null; });
  canvas.addEventListener('keydown', event => {
    if (renderer.xr.isPresenting) return;
    const directions = {ArrowLeft: [.12, 0], ArrowRight: [-.12, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12]};
    if (event.key === 'Home') viewpoint();
    else if (Object.hasOwn(directions, event.key)) look(...directions[event.key]);
    else return;
    event.preventDefault();
  });
  function resize() {
    if (renderer.xr.isPresenting) return;
    const {width,height}=viewport.getBoundingClientRect();
    renderer.setSize(width,height,false);
    camera.aspect=width/height;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(viewport);
  resize();
  const ray=new THREE.Raycaster();
  function select() {
    const targets = [screen];
    if (current?.phase === 'received') targets.push(passport);
    if (current?.phase === 'arrival' || current?.phase === 'interview') targets.push(traveller.person);
    const hit=ray.intersectObjects(targets,true)[0];
    if (!hit || !current) return;
    if (hit.object !== screen) {
      if (current.phase === 'received') return act('scan');
      return act(current.phase === 'arrival' ? 'ask' : 'take');
    }
    const x=hit.uv.x*panel.width,y=(1-hit.uv.y)*panel.height;
    const zone=hitZones.find(b=>x>=b.x && x<=b.x+b.w && y>=b.y && y<=b.y+b.h);
    if(zone) act(zone.key);
  }
  renderer.domElement.addEventListener('click', event=>{
    if (renderer.xr.isPresenting || locationId !== 'desk' || dragged) return;
    const r=renderer.domElement.getBoundingClientRect();
    ray.setFromCamera({x:2*(event.clientX-r.left)/r.width-1,y:1-2*(event.clientY-r.top)/r.height},camera);
    select();
  });

  async function enterVR() {
    try {
      const session=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']});
      rig.position.set(7.03,.18,10.04);
      camera.position.set(0,0,0); camera.rotation.set(0,0,0);
      await renderer.xr.setSession(session);
      vrMap.visible = true; drawMap();
      $('scene-status').textContent='Point a controller at the monitor and press the trigger.';
    } catch {
      rig.position.set(0,0,0); viewpoint();
      $('scene-status').textContent='The headset session could not start. The desk controls are available below.';
    }
  }
  if (navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(()=>false)) {
    $('vr').hidden=false;
    $('vr').onclick=enterVR;
    for(let hand=0;hand<2;hand++) {
      const controller=renderer.xr.getController(hand);
      rig.add(controller);
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-2.4)]),new THREE.LineBasicMaterial({color:0x97e4fc}));
      controller.add(line);
      controller.addEventListener('select',()=>{ray.setFromXRController(controller);select();});
    }
    renderer.xr.addEventListener('sessionend',()=>{
      vrMap.visible = false;
      rig.position.set(0,0,0); viewpoint(); resize(); $('scene-status').textContent='';
    });
  }
  let lastTime, lastMapTime = 0;
  let mapDirty = false;
  renderer.setAnimationLoop(time => {
    const elapsed = lastTime === undefined ? 0 : Math.min((time - lastTime) / 1000, .1);
    lastTime = time;
    if (traveller.tick(elapsed)) mapDirty = true;
    if (mapDirty && time - lastMapTime > 65) {
      drawMap(); lastMapTime = time; mapDirty = false;
    }
    renderer.render(world,camera);
  });
  return {update};
}
