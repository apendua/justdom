import * as THREE from "three";

/**
 * The room the slides are shown in: a pull-down projector screen the slide
 * hangs on, and a projector on the ceiling behind the viewer whose beam
 * reaches the screen. Everything here is in metres, in the frame of the
 * screen's centre, which is where the slide's centre is.
 *
 * The slide itself stays the page's panel, drawn crisp: the beam is drawn
 * before the panel, which covers it, so nothing the room adds is laid over
 * the slide's text.
 */

/** Half the slide's size, in metres: 1920 by 1080 px at 0.8 mm a px. */
export interface SlideSize {
  halfWidth: number;
  halfHeight: number;
}

/** Where the ceiling is, above the screen's centre. */
const CEILING = 1.4;

/** Where the projector's lens is, from the screen's centre. */
const LENS = new THREE.Vector3(0, 0.66, 1.72);

/**
 * The screen, its roller case and bar, the projector and its beam, built
 * once. `dispose` frees what they hold on the GPU.
 */
export function projectorRoom({ halfWidth, halfHeight }: SlideSize): {
  room: THREE.Group;
  dispose: () => void;
} {
  const room = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) =>
    new THREE.Mesh(own(geometry), material);

  const fabric = own(new THREE.MeshLambertMaterial({ color: "#d8d4cb" }));
  const masking = own(new THREE.MeshBasicMaterial({ color: "#07090d" }));
  const casing = own(
    new THREE.MeshStandardMaterial({ color: "#2b303a", roughness: 0.45, metalness: 0.6 }),
  );
  const caps = own(new THREE.MeshStandardMaterial({ color: "#11141a", roughness: 0.7 }));
  const cable = own(new THREE.MeshBasicMaterial({ color: "#3a404c" }));

  // The fabric, with a black drop above the picture as a real screen has,
  // and a black border round the picture that the slide fills but for a
  // finger's width.
  const fabricWidth = halfWidth * 2 + 0.16;
  const fabricTop = halfHeight + 0.12;
  const fabricBottom = -halfHeight - 0.07;
  const sheet = mesh(new THREE.PlaneGeometry(fabricWidth, fabricTop - fabricBottom), fabric);
  sheet.name = "projector screen";
  sheet.position.set(0, (fabricTop + fabricBottom) / 2, -0.01);
  const drop = mesh(new THREE.PlaneGeometry(fabricWidth, fabricTop - halfHeight - 0.03), masking);
  drop.position.set(0, (fabricTop + halfHeight + 0.03) / 2, -0.008);
  const border = mesh(
    new THREE.PlaneGeometry(halfWidth * 2 + 0.06, halfHeight * 2 + 0.06),
    masking,
  );
  border.position.set(0, 0, -0.006);

  // The roller case the fabric comes out of, and the weighted bar it hangs
  // straight by, both lying along x.
  const caseRadius = 0.05;
  const caseLength = fabricWidth + 0.14;
  const roller = mesh(new THREE.CylinderGeometry(caseRadius, caseRadius, caseLength, 32), casing);
  roller.rotation.z = Math.PI / 2;
  roller.position.set(0, fabricTop + caseRadius * 0.6, -0.01);
  const capGeometry = own(
    new THREE.CylinderGeometry(caseRadius * 1.08, caseRadius * 1.08, 0.02, 32),
  );
  const endCaps = [-1, 1].map((side) => {
    const cap = new THREE.Mesh(capGeometry, caps);
    cap.rotation.z = Math.PI / 2;
    cap.position.set((side * caseLength) / 2, roller.position.y, -0.01);
    return cap;
  });
  const bar = mesh(new THREE.CylinderGeometry(0.012, 0.012, fabricWidth + 0.02, 16), casing);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, fabricBottom - 0.006, -0.01);
  const pull = mesh(new THREE.TorusGeometry(0.022, 0.005, 8, 24), casing);
  pull.position.set(0, fabricBottom - 0.04, -0.01);

  // The case hangs from the ceiling on two cables.
  const cableLength = CEILING - roller.position.y;
  const cableGeometry = own(new THREE.CylinderGeometry(0.002, 0.002, cableLength, 6));
  const cables = [-1, 1].map((side) => {
    const line = new THREE.Mesh(cableGeometry, cable);
    line.position.set(side * (caseLength / 2 - 0.12), roller.position.y + cableLength / 2, -0.01);
    return line;
  });

  // The projector, on a rod from the ceiling, its lens facing the screen.
  const projector = new THREE.Group();
  projector.position.copy(LENS);
  const body = mesh(new THREE.BoxGeometry(0.3, 0.1, 0.26), casing);
  body.position.z = 0.13;
  const lens = mesh(
    new THREE.CylinderGeometry(0.032, 0.036, 0.03, 24),
    own(new THREE.MeshBasicMaterial({ color: "#fff4dc" })),
  );
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 0, 0.005);
  const rod = mesh(new THREE.CylinderGeometry(0.012, 0.012, CEILING - LENS.y, 8), cable);
  rod.position.set(0, (CEILING - LENS.y) / 2, 0.13);
  projector.add(body, lens, rod);

  const beam = new THREE.Mesh(own(beamGeometry(halfWidth, halfHeight)), own(beamMaterial()));
  // Drawn before every piece of the panel and never written to the depth
  // buffer, so the slide's opaque background covers it where the two
  // overlap, and the beam cannot tint the slide or hide anything.
  beam.renderOrder = -1;
  beam.frustumCulled = false;
  beam.name = "projector beam";

  room.add(sheet, drop, border, roller, ...endCaps, bar, pull, ...cables, projector, beam);

  // The room is dim: a faint fill, and the light the slide throws back
  // onto the case and the bar just in front of it.
  const fill = new THREE.AmbientLight("#9fb0cc", 0.35);
  const spill = new THREE.PointLight("#fff1d6", 1.2, 3, 2);
  spill.position.set(0, 0, 0.6);
  room.add(fill, spill);

  return {
    room,
    dispose: () => {
      for (const thing of owned) {
        thing.dispose();
      }
    },
  };
}

/**
 * The beam's four sides, from the lens to the edges of the slide. Each
 * vertex says how far along the beam it is, 0 at the lens and 1 at the
 * screen, and which of the side's two long edges it is on, so that the
 * material can fade the beam out along its length and soften its edges.
 */
function beamGeometry(halfWidth: number, halfHeight: number): THREE.BufferGeometry {
  const corners = [
    [-halfWidth, -halfHeight],
    [halfWidth, -halfHeight],
    [halfWidth, halfHeight],
    [-halfWidth, halfHeight],
  ];
  const positions: number[] = [];
  const along: number[] = [];
  const edges: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[(i + 1) % 4];
    positions.push(LENS.x, LENS.y, LENS.z, ax, ay, 0, bx, by, 0);
    along.push(0, 1, 1);
    edges.push(0, 0, 1, 0, 0, 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  geometry.setAttribute("edges", new THREE.Float32BufferAttribute(edges, 2));
  return geometry;
}

/**
 * Haze lit by the beam: brightest a little way out of the lens, gone by the
 * time it reaches the screen (where the slide covers it anyway), and faint
 * at the beam's edges, where a real beam has no hard line. Added to what is
 * behind it, so where two sides overlap they glow a little more, as haze
 * does.
 */
function beamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { color: { value: new THREE.Color("#ffe9c4") } },
    vertexShader: /* glsl */ `
      attribute float along;
      attribute vec2 edges;
      varying float vAlong;
      varying vec2 vEdges;
      void main() {
        vAlong = along;
        vEdges = edges;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      varying float vAlong;
      varying vec2 vEdges;
      void main() {
        // How far across the side, 0 on either long edge and 0.5 between:
        // both values grow from 0 at the lens, and the divide takes that out.
        float across = min(vEdges.x, vEdges.y) / max(vEdges.x + vEdges.y, 1e-4);
        float soft = smoothstep(0.0, 0.25, across);
        float rise = smoothstep(0.0, 0.08, vAlong);
        float fade = pow(1.0 - vAlong, 2.2);
        gl_FragColor = vec4(color * 0.07 * soft * rise * fade, 1.0);
      }
    `,
  });
}
