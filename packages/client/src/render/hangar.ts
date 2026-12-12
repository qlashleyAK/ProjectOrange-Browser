import * as THREE from 'three';
import { CLASSES, type ClassId } from '@orange/shared';
import { buildShip, type ShipModel } from '../ships/models';

// The screen-space horizon stays fixed while the player orbits the model. All
// colors are linear HDR, composited through the same bloom/grade as a match.
function horizon() {
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { aspect: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float aspect;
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
        for(int i=0;i<6;i++){
          v += a*noise(p); a*=.52;
          p=mat2(1.62,-1.27,1.27,1.62)*p+3.71;
        }
        return v;
      }
      float stars(vec2 p) {
        vec2 cell=floor(p);
        float seed=hash(cell);
        vec2 off=vec2(hash(cell+4.),hash(cell+9.))*.7+.15;
        float d=length(fract(p)-off);
        return smoothstep(.87,1.,seed)*exp(-d*d*440.)*(.4+1.7*seed);
      }
      void main() {
        vec2 p=(vUv-vec2(.70,.56))*vec2(aspect,1.);
        float clouds=fbm(p*5.);
        vec3 sky=vec3(.004,.01,.026)+vec3(.048,.106,.20)*pow(clouds,2.)+
          vec3(.50,.73,1.)*(stars(p*58.)+.45*stars(p*107.));
        vec2 c = p - vec2(.57,-1.82);
        float r = length(c);
        float h = r-1.77;
        vec2 sun = p-vec2(.34,-.065);
        float light = exp(-length(sun)*3.4);
        vec3 haze=mix(vec3(.075,.32,.69),vec3(1.,.42,.18),light);
        sky += haze*(.25*exp(-abs(h)*6.)+.82*exp(-abs(h)*80.));
        if (h < 0.) {
          // Foreshortened cloud belts and broken land at the terminator.
          vec2 q = vec2(atan(c.x,c.y)*9.,sqrt(-h)*8.);
          float f=fbm(q+fbm(q*2.));
          float ocean=fbm(q*3.3+f*3.);
          vec3 surface=mix(vec3(.009,.029,.072),vec3(.064,.17,.28),smoothstep(.43,.59,ocean));
          surface += vec3(.48,.65,.82)*smoothstep(.49,.83,f);
          sky=surface*(.15+light)*exp(h*3.)+haze*(.38*exp(h*14.)+1.1*exp(h*82.));
        }
        sky+=vec3(1.,.63,.3)*light*(.09+.002/max(.001,length(sun)));
        sky+=vec3(1.,.72,.47)*exp(-abs(sun.y)*370.)*exp(-abs(sun.x)*9.);
        gl_FragColor=vec4(sky,1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}

/** A separate scene keeps the orbit view out of the map's fog, shadow and visibility logic. */
export class Hangar {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, .1, 120);
  private sky = horizon();
  private pivot = new THREE.Group();
  private ship?: ShipModel;
  private rocks: THREE.InstancedMesh;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(environment: THREE.Texture | null) {
    this.scene.environment = environment;
    this.scene.environmentIntensity = .78;
    this.scene.add(this.sky, this.pivot, new THREE.HemisphereLight(0xc5e4ff, 0x384f65, 1.05));
    const softbox = (tint: number, intensity: number, x: number, y: number, z: number) => {
      const light = new THREE.DirectionalLight(tint, intensity);
      light.position.set(x, y, z);
      this.scene.add(light);
    };
    softbox(0xe5f5ff, 2.6, -5, 8, 4);
    softbox(0x7ec6ff, 3.6, -3, 3, -6);
    softbox(0xffbb76, 4.8, 5, -1, -4);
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
      color: 0x252c37, roughness: .94, flatShading: true,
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
  }

  update(id: ClassId, yaw: number, pitch: number, seconds: number): void {
    if (this.ship?.classId !== id) {
      this.ship?.dispose();
      this.pivot.clear();
      this.ship = buildShip(id, { dart: 4, mule: 0, scythe: 3, brute: 8 }[id]);
      this.pivot.add(this.ship.group);
    }
    const w = innerWidth, h = innerHeight;
    const compact = w < 760 && h > w;
    const centerX = compact ? .5 : .70, centerY = compact ? Math.max(.178, 130 / h) : .40;
    this.camera.setViewOffset(w, h, (.5-centerX)*w, (.5-centerY)*h, w, h);
    this.sky.material.uniforms.aspect.value = w/h;
    const t = this.reduced.matches ? 0 : seconds;
    this.rocks.rotation.y = Math.sin(.048*t)*.09;
    const def = CLASSES[id];
    const span = Math.max(def.size.z, def.size.x);
    const size = compact ? Math.min(.65*w/h,.295) : Math.min(.47*w/h,.79);
    this.pivot.scale.setScalar(2 * this.camera.position.z * Math.tan(Math.PI/10) * size / span);
    this.pivot.position.y = .085 * Math.sin(t * .86);
    const blade = id === 'scythe';
    this.pivot.rotation.set((blade ? .77 : .43) + pitch, (blade ? 2.58 : 2.16) + yaw + .105*Math.sin(t*.38), .10, 'ZXY');
    this.ship.animate(t);
  }
}
