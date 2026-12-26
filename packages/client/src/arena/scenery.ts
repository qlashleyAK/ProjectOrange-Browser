import * as THREE from 'three';
import type { ArenaData, Prop } from '@orange/shared';
import { GLOW_OUT, SOLID_OUT } from '../render/output';
import type { ArenaMaterials } from './materials';

type AddGeometry = (zone: string, mat: THREE.Material, geom: THREE.BufferGeometry) => void;
type AddObject = (zone: string, object: THREE.Object3D) => void;
const TAU = 2 * Math.PI;

/** One instanced draw per room. Bright at the lamp, feathered where the beam grazes the view. */
function lightWells(sources: THREE.Matrix4[], tint: number): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTint: { value: new THREE.Color(tint) } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vNormalVS; varying vec3 vEye; varying float vHeight;
      void main() {
        mat4 mv = modelViewMatrix * instanceMatrix;
        vec4 v = mv * vec4(position,1.);
        vNormalVS = mat3(mv)*vec3(normal.x,0.,normal.z);
        vEye = -v.xyz;
        vHeight = uv.y;
        gl_Position = projectionMatrix*v;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying vec3 vNormalVS; varying vec3 vEye; varying float vHeight;
      void main() {
        float front = max(0.,dot(normalize(vNormalVS),normalize(vEye)));
        float a = front*front*vHeight*vHeight*smoothstep(1.,9.,length(vEye));
        gl_FragColor = vec4(uTint, a*.19);
        ${GLOW_OUT}
      }`,
  });
  const geo = new THREE.CylinderGeometry(.13, 1, 1, 16, 1, true).translate(0,-.5,0);
  const batch = new THREE.InstancedMesh(geo, material, sources.length);
  batch.name = 'lamp-scatter';
  sources.forEach((m,i) => batch.setMatrixAt(i,m));
  return batch;
}

/** Clusters of folded leaves, colored from violet stem to translucent jade tip. */
function fronds(props: Prop[], clock: THREE.IUniform<number>): THREE.Mesh {
  const points: number[] = [], tones: number[] = [];
  for (const p of props) {
    if (p.kind !== 'limb' || p.role !== 'branch') continue;
    const tip = p.points[p.points.length-1]!;
    let seed = p.seed;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const scale = 3.5 + 6.2 * rand();
    const hue = rand();
    const vertex = (x: number,y: number,z: number,t: number) => {
      points.push(tip.x+x*scale,tip.y+y*scale,tip.z+z*scale);
      tones.push(t,hue);
    };
    for (let i = 0; i < 7; i++) {
      const a = i*2.4 + rand()*.65, x = Math.cos(a), z = Math.sin(a);
      const h = rand()*.96-.38, length = .65 + rand()*.52;
      for (const s of [-1,1]) {
        const side = () => vertex(.44*x-.155*s*z,h*.37,.44*z+.155*s*x,.39);
        const fold = () => vertex(x*.44,h*.37+.11,z*.44,.61);
        vertex(0,0,0,0); side(); fold();
        fold(); side(); vertex(x*length,h-.18,z*length,1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('tone',new THREE.Float32BufferAttribute(tones,2));
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: clock },
    vertexShader: /* glsl */ `
      attribute vec2 tone; uniform float uTime;
      varying vec2 vTone; varying float vDist;
      void main() {
        vec3 p = position;
        p.y += tone.x*tone.x*.35*sin(dot(p.xz,vec2(.14,.22))+uTime*.71);
        vec4 v = modelViewMatrix*vec4(p,1.);
        vTone = tone; vDist = length(v.xyz);
        gl_Position = projectionMatrix*v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vTone; varying float vDist;
      void main() {
        vec3 tip = mix(vec3(.027,.64,.47),vec3(.26,.17,.84),vTone.y);
        vec3 col = mix(vec3(.006,.013,.045),tip,vTone.x*vTone.x);
        col += tip*1.3*smoothstep(.81,.99,vTone.x);
        gl_FragColor = vec4(mix(col,vec3(.006,.019,.036),smoothstep(60.,520.,vDist)),1.);
        ${SOLID_OUT}
      }`,
  }));
  mesh.name = 'glow-fronds';
  return mesh;
}

export function dressArena(arena: ArenaData, mats: ArenaMaterials, add: AddGeometry, object: AddObject): void {
  const { props, rooms, id } = arena.blueprint;
  if (id === 'forest') {
    object('wood', fronds(props,mats.clock));
    return;
  }
  for (const r of rooms) {
    const shafts: THREE.Matrix4[] = [];
    const tint = r.id === 'hub' ? 0x79d9ff : r.landmark;
    const guide = mats.glow(tint, 1.65);
    const frame = mats.prop('darkMetal');
    const band = (x: number,y: number,z: number,radius: number,depth: number,material: THREE.Material) => {
      add(r.id, material, new THREE.CylinderGeometry(radius,radius,depth,32,1,true).translate(x,y,z));
    };
    const box = (x: number,y: number,z: number,w: number,h: number,d: number,mat: THREE.Material,angle=0) => {
      add(r.id,mat,new THREE.BoxGeometry(w,h,d).rotateY(-angle).translate(x,y,z));
    };
    for (const p of props) {
      if (p.room !== r.id) continue;
      const { x,y,z } = p.center;
      const mineLamp = p.kind === 'cylinder' && p.material === 'emissive' && p.height === .12;
      const ceiling = p.kind === 'box' && p.material === 'emissive' && p.size.x === 6 && p.size.z === 3;
      if (mineLamp || ceiling) {
        const reach = Math.min(57,r.size.y*.76);
        shafts.push(new THREE.Matrix4().makeScale(reach*.23,reach,reach*.23).setPosition(x,y-.12,z));
      }
      if (p.kind === 'box' && p.material === 'sky') {
        // A dark sill and lintel tie successive panes together. Keep the luminous
        // wayfinding strip on the lower edge so it reads even when inverted.
        const w = p.size.x, d = p.size.z;
        for (const dy of [-1,1]) box(x,y+dy*p.size.y*.5,z,w+.85,.88,d+.85,frame);
        box(x,y-p.size.y*.5+.57,z,w+.67,.18,d+.67,guide);
      }
      if (r.theme === 'office' && p.kind === 'cylinder' && p.material === 'concrete' && p.height === r.size.y) {
        // Floors have their own wayfinding colors, repeated on the elevator cores and coves.
        for (const off of [-16,16]) {
          band(x,y+off,z,p.radius+.16,2.4,frame);
          band(x,y+off,z,p.radius+.2,.53,guide);
        }
        for (let i = 0; i < 4; i++) {
          const a = TAU*i/4;
          box(x+Math.cos(a)*3.23,y,z+Math.sin(a)*3.23,.22,30,.56,frame,a);
          box(x+Math.cos(a)*3.38,y,z+Math.sin(a)*3.38,.11,28,.15,guide,a);
        }
      }
      if (r.theme === 'garage' && p.kind === 'box' && p.material === 'concrete' && p.size.y === r.size.y) {
        for (const off of [-4,12]) box(x,y+off,z,p.size.x+.15,.48,p.size.z+.15,guide);
      }
    }
    if (r.id === 'hub') {
      // Furnace jackets above and below the catwalks, flush with the existing ribs.
      for (const y of [-31,-7,9,29]) {
        band(0,y,0,9.48,3.4,mats.steel(true));
        for (const dy of [-1.58,1.58]) band(0,y+dy,0,9.55,.18,guide);
        for (let i = 0; i < 24; i++) {
          const a = TAU*i/24;
          box(Math.cos(a)*9.54,y,Math.sin(a)*9.54,.15,1.92,i%3 ? .25 : .91,guide,a);
        }
      }
    }
    if (id === 'gyre') {
      // Ceiling induction tracks are aligned with the axis of each machine room.
      const roof = r.center.y+r.size.y/2;
      const radius = Math.min(r.size.x,r.size.z)*.4;
      for (const rad of [radius*.7,radius]) {
        const ring = new THREE.TorusGeometry(rad,1.15,6,72);
        add(r.id, frame, ring.rotateX(Math.PI/2).translate(r.center.x,roof-.22,r.center.z));
        for (let i = 0; i < 36; i++) {
          const a = TAU*i/36;
          const x = r.center.x + Math.cos(a)*rad, z = r.center.z + Math.sin(a)*rad;
          box(x,roof-1.38,z,.72,.31,rad*.127,guide,a);
          if (i%6 === 0 && rad === radius) {
            box(x,roof-.6,z,5,1.8,5,frame,a);
            box(x,roof-1.56,z,3.6,.27,3.6,guide,a);
            shafts.push(new THREE.Matrix4().makeScale(16,65,16).setPosition(x,roof-1.7,z));
          }
        }
      }
    }
    if (shafts.length) object(r.id,lightWells(shafts,tint));
  }
}

/** Pose these bolted-on details in the rotor's local frame. */
export function rotorTrim(add: (mat: THREE.Material, geom: THREE.BufferGeometry) => void, mats: ArenaMaterials): void {
  const steel = mats.prop('metal', undefined, true);
  const strip = mats.glow(0x56dcff,2.4);
  for (let i = 0; i < 3; i++) {
    const angle = TAU*i/3;
    for (const side of [-1,1]) {
      for (let j = 0; j < 8; j++) {
        const z = side*4.55;
        add(steel,new THREE.BoxGeometry(1.2,5,.38).rotateZ(-.54).translate(16+j*6.5,0,z).rotateY(-angle));
        add(strip,new THREE.BoxGeometry(3.6,.45,.19).translate(19+j*6.5,0,z).rotateY(-angle));
      }
      if (i === 0) add(steel,new THREE.CylinderGeometry(12.48,12.48,2.7,36,1,true).translate(0,side*19,0));
    }
  }
}
