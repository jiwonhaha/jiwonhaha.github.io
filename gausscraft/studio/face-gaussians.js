import * as THREE from 'three';

// Each instance is an ellipse with covariance U Uᵀ + V Vᵀ. Project the two
// surface axes through the perspective Jacobian and rasterize its 3σ footprint.
const vertexShader = `
precision highp float;
precision highp int;
precision highp sampler2D;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform vec2 viewport;
uniform float footprint;
uniform sampler2D shape, appearance;
uniform highp sampler2DArray photographs;
uniform ivec3 captureIds;
uniform vec3 captureWeights;
uniform bool hasPhotographs;
in vec3 position;
in float splatId;
out vec2 gaussianCoord;
flat out vec3 color;
flat out float opacity;
vec4 field(sampler2D data, int slot) {
  int width = textureSize(data, 0).x;
  return texelFetch(data, ivec2(slot % width, slot / width), 0);
}
void main() {
  int slot = int(splatId) * 3;
  vec3 center = field(shape, slot).xyz;
  vec3 U = field(shape, slot+1).xyz, V = field(shape, slot+2).xyz;
  vec3 normal = cross(U, V);
  vec4 eye = modelViewMatrix * vec4(center, 1.0);
  if (eye.z >= -1e-6 || dot(normal, normal) == 0.0) {
    gl_Position = vec4(2,2,2,1);
    return;
  }
  vec3 t = normalize(U), n = normalize(normal), b = cross(n, t);
  vec3 d = normalize(cameraPosition-center);
  vec4 basis = vec4(1, dot(t,d), dot(b,d), dot(n,d));
  color = clamp(vec3(dot(field(appearance,slot),basis),
                     dot(field(appearance,slot+1),basis),
                     dot(field(appearance,slot+2),basis)), 0.0, 1.0);
  if (hasPhotographs) {
    vec3 observed = vec3(0);
    float total = 0.0, strongest = 0.0;
    int width = textureSize(photographs, 0).x;
    ivec2 uv = ivec2(int(splatId) % width, int(splatId) / width);
    for (int i = 0; i < 3; ++i) {
      vec4 sampleView = texelFetch(photographs, ivec3(uv, captureIds[i]), 0);
      float weight = sampleView.a * captureWeights[i];
      observed += weight * sampleView.rgb;
      total += weight;
      strongest = max(strongest, weight);
    }
    color = mix(color, observed/max(total, 1e-6), smoothstep(.02, .65, strongest));
  }
  vec3 u = mat3(modelViewMatrix)*U*footprint, v = mat3(modelViewMatrix)*V*footprint;
  vec2 focal = viewport*.5*vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  vec2 du = focal*(u.xy - eye.xy*u.z/eye.z)/(-eye.z);
  vec2 dv = focal*(v.xy - eye.xy*v.z/eye.z)/(-eye.z);
  float xx = du.x*du.x + dv.x*dv.x, yy = du.y*du.y + dv.y*dv.y;
  float xy = du.x*du.y + dv.x*dv.y;
  float determinant = du.x*dv.y-du.y*dv.x;
  xx += .20;
  yy += .20;
  float halfTrace = .5*(xx+yy);
  float delta = length(vec2(.5*(xx-yy),xy));
  float angle = delta > .00001 ? .5*atan(2.0*xy, xx-yy) : 0.0;
  vec2 major = vec2(cos(angle),sin(angle));
  vec2 minor = vec2(-major.y,major.x);
  gaussianCoord = 3.0*position.xy;
  vec2 pixelOffset = major*sqrt(halfTrace+delta)*gaussianCoord.x
                   + minor*sqrt(max(.20,halfTrace-delta))*gaussianCoord.y;
  opacity = .97*min(1.0,abs(determinant)/sqrt(max(.04,xx*yy-xy*xy)));
  gl_Position = projectionMatrix * eye;
  gl_Position.xy += 2.0*pixelOffset/viewport*gl_Position.w;
}`;

const fragmentShader = `
precision highp float;
in vec2 gaussianCoord;
flat in vec3 color;
flat in float opacity;
out vec4 pixel;
void main() {
  float r2 = dot(gaussianCoord,gaussianCoord);
  float alpha = opacity*exp(-.5*r2);
  if (r2 > 9.0 || alpha < 1.0/255.0) discard;
  pixel = vec4(color,alpha);
}`;

function table(texels, maxSize) {
  const width = Math.min(maxSize, 2048, texels);
  const height = Math.ceil(texels/width);
  if (height > maxSize) throw new Error('This Gaussian scene exceeds the graphics texture limit.');
  const texture = new THREE.DataTexture(new Float32Array(width*height*4), width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

export class FaceGaussians {
  constructor(buffer, maxSize) {
    const header = new DataView(buffer);
    const version = header.getUint32(0);
    const hasPhotographs = version === 0x46475332;
    if (!hasPhotographs && version !== 0x46475331) throw new Error('Invalid Gaussian scene.');
    this.count = header.getUint32(4, true);
    this.faces = header.getUint32(8, true);
    this.views = header.getUint32(12, true);
    const recordsEnd = 16 + this.count*64;
    if (!this.count || buffer.byteLength < recordsEnd + (hasPhotographs ? 4 : 0)) throw new Error('Incomplete Gaussian scene.');
    const layers = hasPhotographs ? header.getUint32(recordsEnd, true) : 0;
    if (layers > 24 || buffer.byteLength !== recordsEnd + (hasPhotographs ? 4 + layers*(12+this.count*4) : 0)) throw new Error('Invalid photo records.');
    const records = new Float32Array(buffer, 16, this.count*16);
    this.bindings = new Float32Array(this.count*4);
    this.shape = table(this.count*3, maxSize);
    this.appearance = table(this.count*3, maxSize);
    this.captures = [];
    this.captureIds = new Int32Array(3);
    this.captureWeights = new Float32Array(3);
    this.eyeDirection = new THREE.Vector3();
    if (layers) {
      const width = this.shape.image.width, height = Math.ceil(this.count/width);
      const data = new Uint8Array(width*height*4*layers);
      let offset = recordsEnd + 4;
      for (let layer = 0; layer < layers; layer++) {
        const position = new THREE.Vector3().fromArray(new Float32Array(buffer, offset, 3));
        this.captures.push({layer, position, direction: new THREE.Vector3(), angleGap: 0});
        offset += 12;
        data.set(new Uint8Array(buffer, offset, this.count*4), layer*width*height*4);
        offset += this.count*4;
      }
      this.photographs = new THREE.DataArrayTexture(data, width, height, layers);
      this.photographs.needsUpdate = true;
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    geo.setIndex([0,1,2, 0,2,3]);
    this.order = new THREE.InstancedBufferAttribute(new Float32Array(this.count), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('splatId', this.order);
    geo.instanceCount = this.count;
    this.depth = new Float32Array(this.count);
    this.buckets = new Int32Array(65536);
    this.lastDirection = new THREE.Vector3();
    const colors = this.appearance.image.data;
    for (let i = 0; i < this.count; i++) {
      const offset = i*16;
      const face = records[offset];
      if (!Number.isInteger(face) || face < 0 || face >= this.faces) throw new Error('Invalid Gaussian face binding.');
      this.bindings.set(records.subarray(offset, offset+4), i*4);
      for (let c=0; c<3; c++) {
        for (let k=0; k<4; k++) colors[i*12+c*4+k] = records[offset+4+k*3+c];
      }
    }
    this.viewport = new THREE.Vector2();
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader, fragmentShader,
      uniforms: {shape: {value: this.shape}, appearance: {value: this.appearance},
        viewport: {value: this.viewport}, footprint: {value: 1},
        hasPhotographs: {value: layers > 0}, photographs: {value: this.photographs || null},
        captureIds: {value: this.captureIds}, captureWeights: {value: this.captureWeights}},
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false
    });
    this.object = new THREE.Mesh(geo, mat);
    this.object.name = 'Face-bound Gaussian reconstruction';
    this.object.frustumCulled = false;
  }

  setCaptureCenter(center) {
    this.captureCenter = center.clone();
    for (const view of this.captures) view.direction.subVectors(view.position, center).normalize();
  }

  bindPose(model) {
    // OBJLoader emits one non-indexed triangle per OBJ face, in file order.
    const triangles = new Float32Array(this.faces*9);
    let offset = 0;
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.attributes.position;
      triangles.set(pos.array, offset);
      offset += pos.count*3;
    });
    if (offset !== triangles.length) throw new Error('The mesh and Gaussian bindings have different topology.');
    const data = this.shape.image.data;
    for (let i=0; i<this.count; i++) {
      const p = i*4, out = i*12, a = this.bindings[p]*9;
      const u = this.bindings[p+1], v = this.bindings[p+2], sigma = this.bindings[p+3];
      for (let k=0; k<3; k++) {
        const origin = triangles[a+k];
        const ab = triangles[a+3+k]-origin, ac = triangles[a+6+k]-origin;
        data[out+k] = origin + u*ab + v*ac;
        data[out+4+k] = sigma*ab;
        data[out+8+k] = sigma*(2*ac-ab)/Math.sqrt(3);
      }
    }
    this.shape.needsUpdate = true;
    this.lastDirection.set(0,0,0);
  }

  prepare(camera, renderer) {
    renderer.getDrawingBufferSize(this.viewport);
    camera.updateMatrixWorld();
    if (this.captures.length) {
      this.eyeDirection.subVectors(camera.position, this.captureCenter).normalize();
      for (const view of this.captures) view.angleGap = Math.max(0, 1 - this.eyeDirection.dot(view.direction));
      this.captures.sort((a,b) => a.angleGap - b.angleGap);
      const nearest = this.captures[0].angleGap;
      // At a captured angle one photograph supplies coherent detail across the
      // surface. Between cameras, blend continuously and fade to the fitted color.
      for (let i = 0; i < 3; i++) {
        const view = this.captures[i];
        this.captureIds[i] = view?.layer ?? 0;
        this.captureWeights[i] = view ? Math.exp(-8*view.angleGap) * ((.003+nearest)/(.003+view.angleGap))**2 : 0;
      }
    }
    const m = camera.matrixWorldInverse.elements;
    if (this.lastDirection.x === m[2] && this.lastDirection.y === m[6] && this.lastDirection.z === m[10]) return;
    this.lastDirection.set(m[2],m[6],m[10]);
    const data = this.shape.image.data;
    let min = Infinity, max = -Infinity;
    for (let i=0; i<this.count; i++) {
      const p = i*12;
      const z = this.depth[i] = Math.fround(m[2]*data[p]+m[6]*data[p+1]+m[10]*data[p+2]);
      min = Math.min(min,z);
      max = Math.max(max,z);
    }
    // Stable, global back-to-front ordering across all mesh material groups.
    this.buckets.fill(0);
    const scale = 65535/Math.max(max-min, 1e-12);
    for (let i=0; i<this.count; i++) {
      const bin = Math.min(65535, Math.floor((this.depth[i]-min)*scale));
      this.depth[i] = bin;
      this.buckets[bin]++;
    }
    let first = 0;
    for (let bin=0; bin<this.buckets.length; bin++) {
      const size = this.buckets[bin];
      this.buckets[bin] = first;
      first += size;
    }
    for (let i=0; i<this.count; i++) this.order.array[this.buckets[this.depth[i]]++] = i;
    this.order.needsUpdate = true;
  }

  toPly() {
    // Export the planar covariance as its two principal scales plus a thin
    // normal axis for 3DGS viewers. Rotate the local appearance into world SH1.
    const fields = ['x','y','z','nx','ny','nz','f_dc_0','f_dc_1','f_dc_2'];
    for (let k=0; k<9; k++) fields.push('f_rest_'+k);
    fields.push('opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3',
                'face_id','bary_u','bary_v','face_sigma');
    const header = ['ply','format binary_little_endian 1.0','element vertex '+this.count,
      ...fields.map(name => 'property float '+name),'end_header',''].join('\n');
    const output = new Float32Array(this.count*fields.length);
    const shape = this.shape.image.data, colors = this.appearance.image.data;
    const u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
    const t = new THREE.Vector3(), b = new THREE.Vector3(), major = new THREE.Vector3();
    const minor = new THREE.Vector3(), coefficient = new THREE.Vector3();
    const rotation = new THREE.Matrix4(), quat = new THREE.Quaternion();
    for (let i=0; i<this.count; i++) {
      const p = i*12, out = i*fields.length;
      u.fromArray(shape,p+4);
      v.fromArray(shape,p+8);
      n.crossVectors(u,v).normalize();
      t.copy(u).normalize();
      b.crossVectors(n,t);
      const uu = u.lengthSq(), vv = v.lengthSq(), uv = u.dot(v);
      const angle = .5*Math.atan2(2*uv,uu-vv);
      major.copy(u).multiplyScalar(Math.cos(angle)).addScaledVector(v,Math.sin(angle));
      const scaleA = Math.max(major.length(), 1e-10);
      const scaleB = Math.max(minor.crossVectors(u,v).length()/scaleA, 1e-10);
      major.normalize();
      minor.crossVectors(n,major);
      quat.setFromRotationMatrix(rotation.makeBasis(major,minor,n)).normalize();
      for (let c=0; c<3; c++) {
        output[out+c] = shape[p+c];
        output[out+6+c] = (colors[p+4*c]-.5)/.2820947918;
        coefficient.copy(t).multiplyScalar(colors[p+4*c+1]).addScaledVector(b,colors[p+4*c+2])
          .addScaledVector(n,colors[p+4*c+3]);
        output[out+9+3*c] = coefficient.y/.4886025119;
        output[out+10+3*c] = -coefficient.z/.4886025119;
        output[out+11+3*c] = coefficient.x/.4886025119;
      }
      n.toArray(output,out+3);
      output[out+18] = Math.log(.97/.03);
      output[out+19] = Math.log(scaleA);
      output[out+20] = Math.log(scaleB);
      output[out+21] = Math.log(scaleB*.01);
      output[out+22] = quat.w;
      output[out+23] = quat.x;
      output[out+24] = quat.y;
      output[out+25] = quat.z;
      output.set(this.bindings.subarray(i*4,i*4+4),out+26);
    }
    return new Blob([header,output],{type:'application/octet-stream'});
  }

  dispose() {
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.shape.dispose();
    this.appearance.dispose();
    this.photographs?.dispose();
  }
}
