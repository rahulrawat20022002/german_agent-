import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

/* ---------------------------------------------------------------------------
 * The site's 3D layer: a noise-displaced shader orb ("Lena's presence"),
 * floating German phrases rendered as sprites, and a particle field.
 * Everything is driven by two refs (no React re-renders per frame):
 *   progressRef.current.target — page scroll progress 0..1
 *   mouseRef.current           — pointer position, normalized -1..1
 * `calm` switches to a subdued state behind the chat view.
 * ------------------------------------------------------------------------- */

// --- GLSL: Ashima 3D simplex noise + orb shaders ---------------------------
const NOISE_GLSL = /* glsl */ `
vec3 mod289(vec3 x){return x - floor(x * (1.0/289.0)) * 289.0;}
vec4 mod289(vec4 x){return x - floor(x * (1.0/289.0)) * 289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
`;

const ORB_VERTEX = /* glsl */ `
uniform float uTime;
varying float vNoise;
varying vec3 vNormal;
varying vec3 vView;
${NOISE_GLSL}
void main() {
  float n = snoise(position * 0.85 + uTime * 0.22);
  float n2 = snoise(position * 2.3 - uTime * 0.14) * 0.35;
  vNoise = n + n2;
  vec3 displaced = position + normal * vNoise * 0.24;
  vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const ORB_FRAGMENT = /* glsl */ `
uniform float uDim;
varying float vNoise;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float fresnel = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.2);
  vec3 deep    = vec3(0.045, 0.045, 0.11);
  vec3 crimson = vec3(0.56, 0.13, 0.20);
  vec3 gold    = vec3(0.97, 0.75, 0.36);
  float t = smoothstep(-0.95, 1.15, vNoise);
  vec3 col = mix(deep, crimson, t);
  col = mix(col, gold, clamp(fresnel * 0.95 + smoothstep(0.55, 1.25, vNoise) * 0.4, 0.0, 1.0));
  gl_FragColor = vec4(col * uDim, 1.0);
}
`;

// --- helpers ---------------------------------------------------------------
// Sample a keyframe track [[t, [..values]], ...] at t with smoothstep easing.
function sampleTrack(track, t) {
  if (t <= track[0][0]) return track[0][1];
  for (let i = 0; i < track.length - 1; i++) {
    const [t0, v0] = track[i];
    const [t1, v1] = track[i + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / (t1 - t0);
      const e = f * f * (3 - 2 * f);
      return v0.map((a, k) => a + (v1[k] - a) * e);
    }
  }
  return track[track.length - 1][1];
}

function makeWordTexture(word) {
  const pad = 48;
  const h = 160;
  const font = "italic 600 92px 'Fraunces', Georgia, serif";
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(word).width + pad * 2);
  c.width = w;
  c.height = h;
  const ctx2 = c.getContext("2d");
  ctx2.font = font;
  ctx2.textBaseline = "middle";
  ctx2.fillStyle = "#f3efe6";
  ctx2.fillText(word, pad, h / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { texture: tex, aspect: w / h };
}

function makeDotTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,240,210,1)");
  g.addColorStop(0.4, "rgba(255,220,160,0.5)");
  g.addColorStop(1, "rgba(255,220,160,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// --- orb ---------------------------------------------------------------------
// Where the orb travels as you scroll: [x, y, z, scale]
const ORB_TRACK = [
  [0.0, [2.6, 0.15, -0.8, 1.1]],
  [0.22, [-2.6, -0.1, -1.5, 0.9]],
  [0.5, [2.5, 0.1, -2.2, 1.15]],
  [0.78, [-0.8, 0.1, -1.5, 1.5]],
  [1.0, [0, 0.3, -0.2, 2.0]],
];
const ORB_CALM = [0, 0.8, -6.5, 1.25];

function Orb({ smooth, calm }) {
  const mesh = useRef();
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uDim: { value: 1 } }),
    []
  );

  useFrame((state, dt) => {
    uniforms.uTime.value = state.clock.elapsedTime;
    const target = calm ? ORB_CALM : sampleTrack(ORB_TRACK, smooth.p);
    const m = mesh.current;
    const d = (a, b) => THREE.MathUtils.damp(a, b, 2.2, dt);
    m.position.set(d(m.position.x, target[0]), d(m.position.y, target[1]), d(m.position.z, target[2]));
    const s = d(m.scale.x, target[3]);
    m.scale.setScalar(s);
    m.rotation.y += dt * 0.05;
    uniforms.uDim.value = THREE.MathUtils.damp(uniforms.uDim.value, calm ? 0.3 : 1, 2.2, dt);
  });

  return (
    <mesh ref={mesh} position={[2.3, 0.2, 0]}>
      <icosahedronGeometry args={[1.3, 24]} />
      <shaderMaterial vertexShader={ORB_VERTEX} fragmentShader={ORB_FRAGMENT} uniforms={uniforms} />
    </mesh>
  );
}

// --- floating German phrases -------------------------------------------------
const WORDS = [
  ["Hallo!", [-4.6, 1.6, -2.5]],
  ["Genau.", [3.8, 2.2, -3.5]],
  ["Na klar", [-3.2, -1.8, -1.5]],
  ["Alles klar", [4.6, -1.2, -2.0]],
  ["Wie bitte?", [-5.4, 0.2, -4.0]],
  ["Danke schön", [2.6, -2.6, -4.5]],
  ["Los geht's!", [5.6, 0.9, -5.0]],
  ["Ehrlich?", [-2.2, 2.8, -5.0]],
  ["Stimmt.", [1.4, 3.1, -2.8]],
  ["Gerne!", [-4.8, -2.9, -3.2]],
  ["Doch!", [0.6, -3.2, -1.8]],
  ["Sprich!", [-1.6, 1.2, -6.0]],
  ["Weiter so", [3.2, -0.2, -6.5]],
  ["Bereit?", [-6.0, -1.0, -5.5]],
];

function Words({ smooth, calm }) {
  const group = useRef();
  const [items, setItems] = useState(null);

  // Build textures after the display font has loaded so the canvas text
  // actually renders in Fraunces (falls back gracefully if fonts API absent).
  useEffect(() => {
    let alive = true;
    const build = () => {
      if (!alive) return;
      setItems(
        WORDS.map(([word, pos], i) => {
          const { texture, aspect } = makeWordTexture(word);
          const baseOpacity = THREE.MathUtils.mapLinear(pos[2], -6.5, -1.5, 0.16, 0.5);
          return { word, pos, texture, aspect, baseOpacity, phase: i * 1.7, speed: 0.35 + (i % 5) * 0.11 };
        })
      );
    };
    if (document.fonts?.load) {
      Promise.all([
        document.fonts.load("italic 600 92px 'Fraunces'"),
        document.fonts.ready,
      ]).then(build, build);
    } else {
      build();
    }
    return () => { alive = false; };
  }, []);

  useFrame((state, dt) => {
    if (!group.current) return;
    const g = group.current;
    g.position.y = THREE.MathUtils.damp(g.position.y, smooth.p * 3.0, 2.5, dt);
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, smooth.p * 0.35, 2.5, dt);
    const t = state.clock.elapsedTime;
    const fade = calm ? 0.22 : 1;
    g.children.forEach((sprite, i) => {
      const item = items[i];
      if (!item) return;
      sprite.position.y = item.pos[1] + Math.sin(t * item.speed + item.phase) * 0.18;
      sprite.material.opacity = THREE.MathUtils.damp(sprite.material.opacity, item.baseOpacity * fade, 2.2, dt);
    });
  });

  if (!items) return null;
  const H = 0.52;
  return (
    <group ref={group}>
      {items.map((item) => (
        <sprite key={item.word} position={item.pos} scale={[H * item.aspect, H, 1]}>
          <spriteMaterial map={item.texture} transparent opacity={0} depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

// --- particle field ----------------------------------------------------------
function Particles({ smooth }) {
  const points = useRef();
  const count = 550;
  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 26;
      arr[i * 3 + 1] = (Math.random() - 0.5) * 16;
      arr[i * 3 + 2] = -2 - Math.random() * 10;
    }
    return arr;
  }, []);
  const dotTexture = useMemo(makeDotTexture, []);

  useFrame((state, dt) => {
    const g = points.current;
    g.rotation.z = state.clock.elapsedTime * 0.008;
    g.position.y = THREE.MathUtils.damp(g.position.y, smooth.p * 1.6, 2.5, dt);
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={count} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial
        map={dotTexture}
        size={0.09}
        sizeAttenuation
        transparent
        opacity={0.55}
        depthWrite={false}
        color="#e8c88f"
      />
    </points>
  );
}

// --- rig: smooth scroll progress + mouse-parallax camera ---------------------
function Rig({ progressRef, mouseRef, smooth }) {
  const { camera } = useThree();
  useFrame((_, dt) => {
    smooth.p = THREE.MathUtils.damp(smooth.p, progressRef.current.target, 2.6, dt);
    const m = mouseRef.current;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, m.x * 0.55, 2, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, -m.y * 0.35, 2, dt);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

// --- scene root --------------------------------------------------------------
export default function Scene({ progressRef, mouseRef, calm }) {
  // One shared, mutable smoothed-progress object (never triggers re-renders).
  const smooth = useMemo(() => ({ p: 0 }), []);
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, 8], fov: 42 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
    >
      <fog attach="fog" args={["#07070d", 9, 22]} />
      <Rig progressRef={progressRef} mouseRef={mouseRef} smooth={smooth} />
      <Orb smooth={smooth} calm={calm} />
      <Words smooth={smooth} calm={calm} />
      <Particles smooth={smooth} />
    </Canvas>
  );
}
