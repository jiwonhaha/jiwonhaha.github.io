import * as THREE from 'three';
import {approach, desk, admitted, returned} from './terminal-map.js';

export function createTraveller() {
  const person = new THREE.Group();
  const material = color => new THREE.MeshStandardMaterial({color, roughness: .85});
  const jacket = material('#4c8094'), pants = material('#334451'), skin = material('#b1846e');
  const hair = material('#392e2c'), shoes = material('#283239'), shirt = material('#eee6d8');
  function part(parent, geometry, mat, x, y, z) {
    const obj = new THREE.Mesh(geometry, mat);
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  function oval(parent, mat, x, y, z, w, h, d) {
    const obj = part(parent, new THREE.SphereGeometry(1, 18, 14), mat, x, y, z);
    obj.scale.set(w, h, d);
    return obj;
  }
  const body = new THREE.Group();
  person.add(body);
  oval(body, jacket, 0, 1.05, 0, .24, .32, .145);
  oval(body, shirt, 0, 1.27, .094, .075, .077, .033);
  oval(body, skin, 0, 1.37, 0, .085, .115, .08);
  oval(body, skin, 0, 1.55, .012, .144, .181, .136);
  oval(body, hair, 0, 1.68, -.012, .15, .084, .14);
  oval(body, skin, 0, 1.535, .144, .027, .034, .03);
  for (const side of [-1, 1]) oval(body, hair, side*.055, 1.57, .136, .014, .012, .009);
  const arms = [], legs = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group(), leg = new THREE.Group();
    body.add(arm, leg);
    arm.position.set(side*.20, 1.23, 0); leg.position.set(side*.11, .83, 0);
    oval(arm, jacket, side*.045, -.17, 0, .078, .215, .085);
    oval(arm, skin, side*.045, -.385, .014, .055, .087, .056);
    oval(leg, pants, 0, -.345, 0, .103, .412, .11);
    oval(leg, shoes, 0, -.763, .041, .105, .064, .151);
    arms.push(arm); legs.push(leg);
  }
  const booklet = part(arms[1], new THREE.BoxGeometry(.104,.135,.018), material('#88394d'), .044,-.408,.08);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let path = [], route = [], stride = 0, phase, decision;
  function place([x,z]) { person.position.set(x,.2,z); }
  function settle() {
    if (path.length) place(path[path.length-1]);
    path = [];
    if (phase !== 'feedback') person.rotation.y = .26;
    legs.forEach(leg => leg.rotation.x = 0);
    arms.forEach(arm => arm.rotation.x = 0);
    if (phase === 'interview' || phase === 'record') arms[1].rotation.x = -.86;
    body.position.y = 0;
  }
  function update(view) {
    if (view.phase === phase && (phase !== 'feedback' || decision === view.decision)) return;
    phase = view.phase;
    decision = view.decision;
    person.visible = phase !== 'summary';
    booklet.visible = phase === 'arrival' || phase === 'interview';
    if (phase === 'arrival') {
      jacket.color.set(['#387589','#945d54','#57795f','#756687'][view.index % 4]);
      place(approach[0]); route = approach; path = approach.slice(1);
    } else if (phase === 'feedback') {
      place(desk);
      path = decision ? admitted.slice() : returned.slice();
      route = [desk, ...path];
    } else {
      path = []; route = [];
      place(desk); settle();
    }
    if (reduceMotion.matches) settle();
  }
  function tick(seconds) {
    if (!path.length) return false;
    const [x,z] = path[0], dx = x-person.position.x, dz=z-person.position.z;
    const distance = Math.hypot(dx,dz), step = Math.min(seconds*1.9,distance);
    person.rotation.y = Math.atan2(dx,dz);
    if (distance > 0) {
      person.position.x += dx*step/distance;
      person.position.z += dz*step/distance;
    }
    stride += step*6;
    const swing = Math.sin(stride)*.40;
    legs[0].rotation.x = arms[1].rotation.x = swing;
    legs[1].rotation.x = arms[0].rotation.x = -swing;
    body.position.y = Math.abs(Math.sin(stride))*.025;
    if (step === distance) {
      path.shift();
      if (!path.length) settle();
    }
    return true;
  }
  return {person, update, tick, get route() {return route;}, get walking() {return path.length > 0;}};
}
