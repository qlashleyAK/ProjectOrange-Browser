import * as THREE from 'three';
import type { ClassId } from '@orange/shared';
import { box, cylZ, extrudeOutline, loft, mirrorX, place, taperAndDroop, torusZ, type Part } from './builders';
import type { ShipMaterials } from './materials';

type Section = [z: number, x: number, y: number, halfWidth: number, halfHeight: number];

/** Class-specific skins follow the flight surfaces in ship space. All parts batch into the existing materials. */
export function fitArmor(id: ClassId, parts: Part[], materials: ShipMaterials): void {
  const { hull, dark, accent, glow } = materials;
  const pair = (geom: THREE.BufferGeometry, mat: THREE.Material) => {
    parts.push({ geom, mat }, { geom: mirrorX(geom), mat });
  };
  const shell = (rows: Section[], mat: THREE.Material, exponent = 3.6) => {
    pair(loft(rows.map(([z, xOff, yOff, halfW, halfH]) => ({ z, xOff, yOff, halfW, halfH })), 8, exponent), mat);
  };
  if (id === 'dart') {
    // Split shoulders flare from the cockpit sill into the three engine mounts.
    shell([[-3.25,.32,.03,.04,.06],[-1.65,.57,.1,.15,.18],[-.22,.73,.13,.29,.3],
      [1.3,.79,.11,.31,.34],[3.17,.67,.03,.25,.29],[3.74,.56,.02,.15,.19]], hull);
    shell([[-2.7,.46,.17,.018,.025],[-.3,.84,.39,.096,.048],[1.3,.88,.4,.1,.045],[2.87,.79,.29,.04,.023]], accent);
    const wing = (outline: [number, number][], y: number, mat: THREE.Material) =>
      pair(place(extrudeOutline(outline, .045, .009, 'xz').translate(0, y, 0), [0, -.15, 0], [0, 0, -8]), mat);
    wing([[.83,.1],[2.84,1.95],[2.84,2.28],[1.14,1.13]], .088, dark);
    wing([[1.06,.5],[2.88,2.08],[2.87,2.44],[1.18,1.3]], .126, accent);
    wing([[1.18,1.48],[2.58,2.48],[1.43,2.52]], .095, hull);
    pair(place(box(.06,.07,.56), [2.99,-.51,2.34]), glow);
    // Twin swept canards merge into the dark intake cheek.
    pair(place(extrudeOutline([[.38,-2.42],[1.32,-1.02],[1.24,-.72],[.5,-1.12]], .095,.022,'xz'), [0,-.08,0], [0,0,8]), hull);
    pair(place(extrudeOutline([[1.36,.72],[2.76,1.88],[3.02,1.88],[2.33,.77]],.02,0,'zy'), [.063,0,0]), accent);
    for (const x of [.52, 0]) {
      const geom = place(torusZ(.407,.02,12), [x, x ? -.18 : .52, 3.78]);
      if (x) pair(geom, glow); else parts.push({ geom, mat: glow });
    }
  } else if (id === 'mule') {
    // An armored cab sits ahead of the removable freight spine.
    shell([[-4.69,.85,-.06,.08,.19],[-3.65,1.15,.04,.21,.55],[-2.55,1.28,.03,.23,.79],[-1.92,1.32,0,.15,.69]], dark);
    shell([[-4.62,.89,.07,.055,.12],[-3.45,1.28,.12,.145,.29],[-2.06,1.4,.18,.115,.37]], accent);
    pair(place(box(.26,.12,.07), [.72,-.14,-4.83]), glow);
    for (const z of [-1.05, -.08, .89]) {
      pair(place(box(.92,.19,.87), [.65,1.18,z]), dark);
      pair(place(box(.67,.12,.7), [.65,1.29,z]), hull);
      pair(place(box(.22,.16,.74), [1.03,1.28,z]), accent);
    }
    shell([[-1.62,2.3,.16,.33,.12],[-.71,2.3,.31,.48,.24],[2.51,2.3,.33,.48,.22],[3.47,2.3,.21,.36,.1]], dark);
    pair(place(box(.62,.06,3.1), [2.3,.55,.94]), accent);
    for (const z of [-.32, 2.13]) pair(place(box(1.08,.13,.21), [2.3,.55,z]), hull);
    pair(place(box(.52,.09,.07), [2.3,.27,3.52]), glow);
    for (const y of [-.35,.35]) pair(place(box(.73,.13,.055), [.53,y,3.3], [0,0,-22]), accent);
  } else if (id === 'scythe') {
    // Carapace splits into swept blades, pitching down with the actual wing.
    shell([[-1.83,.46,.34,.08,.1],[-1.04,.75,.5,.37,.24],[-.12,.9,.41,.48,.32],
      [.67,1.04,.21,.34,.24],[1.51,1.25,-.08,.022,.05]], dark, 2.2);
    shell([[-1.52,.52,.57,.02,.024],[-.79,.76,.72,.08,.05],[-.12,1.04,.68,.11,.06],[1.32,1.23,.023,.015,.02]], accent, 2);
    const blade = (points: [number, number][], mat: THREE.Material, rise: number) => {
      const g = extrudeOutline(points,.048,.01,'xz').translate(0,rise,0);
      pair(taperAndDroop(g,.05,.6,4.6), mat);
    };
    blade([[1.1,-1.1],[2.23,-.84],[3.34,-.16],[4.24,.95],[4.55,2.39],[3.7,.94],[2.7,.19],[1.29,-.27]], accent, .19);
    blade([[1.27,-.83],[2.42,-.43],[3.41,.17],[4.21,1.28],[3.15,.41],[2.25,-.03]], dark,.235);
    blade([[1.23,.29],[2.73,.6],[3.86,1.46],[2.88,1.05],[1.42,.92]], hull,.18);
    for (let i = 0; i < 4; i++) {
      const x = 1.66 + i * .29;
      pair(place(box(.06,.045,.32), [x,.17-.05*x*x,.33+i*.114], [0,43,-10]), glow);
    }
  } else {
    // Shingled shoulder armor. The gaps expose the luminous tendon underneath.
    for (const [z,x,y,w] of [[-3.8,1.31,.86,.58],[-2.25,1.59,1.23,.74],[-.56,1.76,1.39,.8],[1.16,1.71,1.36,.79],[2.84,1.53,1.17,.64]] as const) {
      shell([[z-.44,x-.23,y-.16,w*.58,.18],[z+.04,x,y,w,.43],[z+.95,x+.18,y+.13,w*.84,.32],
        [z+1.39,x+.28,y+.15,.09,.08]], hull, 2.8);
      shell([[z-.25,x+.05,y+.18,.065,.03],[z+.13,x+.22,y+.414,.19,.039],[z+1.25,x+.33,y+.285,.048,.032]], accent, 2);
    }
    shell([[-6.78,1.055,-.42,.03,.04],[-5.49,1.33,-.03,.23,.12],[-4.43,1.52,.1,.39,.25],[-3.8,1.5,.11,.32,.31]], hull);
    pair(place(cylZ(.57,.17,10,.61), [1.38,-.5,-5.2]), accent);
    for (const y of [-.45,.45]) {
      pair(place(box(1.04,.105,.23), [.76,y+Math.sign(y)*.358,5.65]), accent);
      pair(place(box(.07,.49,.12), [1.29,y,5.64]), glow);
    }
  }
}
