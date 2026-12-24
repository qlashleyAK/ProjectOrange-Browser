import * as THREE from 'three';
import { CLASSES, type ClassId } from '@orange/shared';
import { buildShip, type ShipModel } from '../ships/models';

// A screen-space backdrop, fixed while the player orbits the model: petrol dark, a thin river of dust and a
// pale moon behind the ship so every hull has something light to stand against. Linear HDR, graded like a match.
function backdrop() {
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { aspect: { value: 1 }, focus: { value: new THREE.Vector2(0.72, 0.58) }, moonR: { value: 0.3 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float aspect, moonR;
      uniform vec2 focus;
      float hash(vec2 p) {
        vec3 h = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        h += dot(h, h.yzx + 33.33);
        return fract((h.x+h.y)*h.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      float fbm(vec2 p) {
        float v=0., a=.5;
        for(int i=0;i<5;i++){ v += a*noise(p); a*=.52; p=mat2(1.62,-1.27,1.27,1.62)*p+3.71; }
        return v;
      }
      float stars(vec2 p, float keep) {
        vec2 cell=floor(p);
        float seed=hash(cell);
        vec2 off=vec2(hash(cell+4.),hash(cell+9.))*.7+.15;
        float d=length(fract(p)-off);
        return smoothstep(keep,1.,seed)*exp(-d*d*520.);
      }
      void main() {
        vec2 p = (vUv-focus)*vec2(aspect,1.);
        vec3 sky = mix(vec3(.0022,.0085,.0115), vec3(.005,.0215,.027), smoothstep(-.7,.6,p.y));
        // the dust river runs up and to the right, the same slope as the rocks
        float along = dot(p, normalize(vec2(1.,.42))), across = dot(p, normalize(vec2(-.42,1.)));
        float body = fbm(vec2(along*2.4,across*5.)+2.);
        float river = exp(-pow((across-.06+.16*(body-.5))*3.4,2.));
        float lanes = smoothstep(.36,.72,fbm(vec2(along*4.6,across*11.)+9.));
        sky += vec3(.012,.05,.058)*river*body + vec3(.08,.14,.14)*river*lanes*lanes*.36;
        float s = stars(p*46.,.86)*1.5 + stars(p*92.+7.,.8)*.55 + stars(p*150.+3.,.74)*.22*river;
        sky += vec3(.86,.97,1.)*s;
        // the moon: chalk, lit hard from the upper right; its night side blots out the stars
        vec2 m = (p-vec2(.03,.035))/moonR;
        float d = length(m);
        float px = fwidth(d);
        float disc = 1.-smoothstep(1.-px,1.+px,d);
        if (disc > 0.) {
          vec3 n = vec3(m, sqrt(max(0.,1.-d*d)));
          vec3 sun = normalize(vec3(.8,.56,.02));
          vec2 g = n.xy/(1.+n.z)*3.4;
          float seas = smoothstep(.4,.62,fbm(g+4.));
          float rough = fbm(g*5.+1.)-.5;
          float lit = smoothstep(-.05,.62,dot(n,sun)+rough*.16);
          vec3 chalk = mix(vec3(.52,.62,.60),vec3(.23,.35,.36),seas)*(1.+rough*.55);
          vec3 moon = chalk*lit*.62+vec3(.0032,.013,.016)*(1.+rough);
          sky = mix(sky, moon, disc);
        }
        sky += vec3(.09,.21,.22)*exp(-max(0.,d-1.)*11.)*(1.-disc)*smoothstep(-.2,1.,dot(normalize(m),vec2(.82,.57)))*.6;
        gl_FragColor=vec4(sky,1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}

/** Peel for the loose oranges in the belt. */
const PEEL = 0xff7a12;

/** A separate scene keeps the orbit view out of the map's fog, shadow and visibility logic. */
export class Hangar {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, .1, 120);
  private sky = backdrop();
  private fruit: THREE.InstancedMesh;
  private pivot = new THREE.Group();
  private ship?: ShipModel;
  private rocks: THREE.InstancedMesh;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(environment: THREE.Texture | null) {
    this.scene.environment = environment;
    this.scene.environmentIntensity = .6;
    this.scene.add(this.sky, this.pivot, new THREE.HemisphereLight(0xd2eef0, 0x23383a, .45));
    const softbox = (tint: number, intensity: number, x: number, y: number, z: number) => {
      const light = new THREE.DirectionalLight(tint, intensity);
      light.position.set(x, y, z);
      this.scene.add(light);
    };
    softbox(0xfff6e8, 1.9, 4, 8, 6);
    softbox(0x9fe6ff, 2.8, 3, 2, -7);
    // the menu's planet is lit too, and throws its color back at the ship
    softbox(0xff7a1c, 2.6, -7, -2.5, 1.5);
    this.camera.position.z = 20;

    // A single batch of fractured basalt silhouettes along the planet's limb.
    let seed = 107;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const rock = new THREE.IcosahedronGeometry(1, 1);
    const pos = rock.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const r = .87 + .18 * Math.sin(9*x + 4*y - 3*z);
      pos.setXYZ(i, x*r, y*r, z*r);
    }
    rock.computeVertexNormals();
    this.rocks = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({
      color: 0x2b3a3d, roughness: .94, flatShading: true,
    }), 154);
    const body = new THREE.Object3D();
    for (let i = 0; i < this.rocks.count; i++) {
      const x = (rand() - .5) * 78;
      const size = .04 + Math.pow(rand(), 6) * (Math.abs(x) < 12 ? .51 : 1.55);
      body.position.set(x, 5 + .24*x + (rand()-.5)*8, -27 - rand()*21);
      body.rotation.set(rand()*6, rand()*6, rand()*6);
      body.scale.set(size, size*(.45+rand()*.45), size*.85);
      body.updateMatrix();
      this.rocks.setMatrixAt(i, body.matrix);
    }
    this.scene.add(this.rocks);
    // ...and a few strays from the cargo
    this.fruit = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({
      color: PEEL, roughness: .42, emissive: PEEL, emissiveIntensity: .12,
    }), 7);
    [[10.5, 5.6, -20, .34], [-1.8, 6.4, -30, .3], [14.5, 1.2, -27, .42], [4.4, 8.4, -34, .36], [17.5, 9.5, -38, .5], [7.6, -4.4, -24, .26], [1.2, -6.8, -30, .34]]
      .forEach(([x, y, z, r], i) => {
        body.position.set(x!, y!, z!);
        body.rotation.set(0, 0, 0);
        body.scale.setScalar(r!);
        body.updateMatrix();
        this.fruit.setMatrixAt(i, body.matrix);
      });
    this.scene.add(this.fruit);
  }

  /** `edge` is where the menu's orange ends, as a fraction of the window's width. */
  update(id: ClassId, yaw: number, pitch: number, seconds: number, edge = .43): void {
    if (this.ship?.classId !== id) {
      this.ship?.dispose();
      this.pivot.clear();
      this.ship = buildShip(id, { dart: 4, mule: 0, scythe: 3, brute: 8 }[id]);
      this.pivot.add(this.ship.group);
    }
    const w = innerWidth, h = innerHeight;
    const compact = w < 760 && h > w;
    // keep the ship in the middle of whatever the orange leaves free
    const centerX = compact ? .5 : (1 + edge) / 2, centerY = compact ? Math.max(.19, 136 / h) : .42;
    this.camera.setViewOffset(w, h, (.5-centerX)*w, (.5-centerY)*h, w, h);
    const u = this.sky.material.uniforms;
    u.aspect!.value = w/h;
    u.focus!.value.set(centerX, 1 - centerY);
    u.moonR!.value = compact ? .15 : Math.min(.35, .4 * (1 - edge) * w / h);
    const t = this.reduced.matches ? 0 : seconds;
    this.rocks.rotation.y = Math.sin(.048*t)*.09;
    this.fruit.rotation.y = Math.sin(.061*t+1.)*.07;
    const def = CLASSES[id];
    const span = Math.max(def.size.z, def.size.x);
    const size = compact ? Math.min(.6*w/h,.27) : Math.min(.7*(1-edge)*w/h,.70);
    this.pivot.scale.setScalar(2 * this.camera.position.z * Math.tan(Math.PI/10) * size / span);
    this.pivot.position.y = .085 * Math.sin(t * .86);
    const blade = id === 'scythe';
    this.pivot.rotation.set((blade ? .77 : .43) + pitch, (blade ? 2.58 : 2.16) + yaw + .105*Math.sin(t*.38), .10, 'ZXY');
    this.ship.animate(t);
  }
}
