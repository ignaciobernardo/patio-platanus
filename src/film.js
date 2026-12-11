// Film camera for a three.js WebGL scene: negative -> print chain after clone.llc scene 06 ("dream"),
// with that scene's values (Vision3 200T negative printed on 2383). The scene is rendered scene-linear
// into a half-float target and developed from there, so bright sources burn and halate like on film.
//   scene linear -> exposure / gate weave -> halation (quarter res) -> highlight burn -> digital-to-film
//   -> negative H&D -> density grain -> printer lights (+flicker) -> print H&D -> projection
//   -> print-to-display -> hue restore -> grade -> sRGB
import * as THREE from "three";

export const FILM = {
  exposure: -5.207917586108076, plate: 0.06092974039026057, inputGamma: 0.9603269946734291,
  highlightBurn: 0.7, hueRestore: 0.2,
  grainStrength: 0.5663407412441023, grainSize: 1.5388148692884736, grainSaturation: 0.1365007806546014,
  halStrength: 0.1303512244681509, halThreshold: 0.2555097090352507, halRadius: 3.0,
  printExposure: -0.08587519484845174, printWarmth: 0.0118071284666619,     // printExposure in stops (x0.301 -> log10)
  weave: 0.3312836459321111, flicker: 0.1902301188668945,
  brightness: 0.02, contrast: 0.17,
  // kodak_200t stock
  d2fR: [1.08, -0.05, -0.03], d2fG: [-0.04, 1.10, -0.06], d2fB: [-0.02, -0.07, 1.09],
  negDmin: [0, 0, 0], negAmp: [2.0865, 2.4854, 2.3796], negSlope: [0.4331, 0.4264, 0.4261], negCenter: [-0.436, -0.3787, -0.3819],
  grainDensityCenter: 0.45, grainDensityWidth: 0.5, grainChannel: [1.1, 1.0, 3.4],
  halSoftness: 0.35, halColor: [1.0, 0.34, 0.07],
  printLights: [1.9149, 1.711, 1.3498],
  prtDmin: [0.0931, 0.0887, 0.1261], prtAmp: [4.0227, 4.0264, 3.9732], prtSlope: [2.0563, 1.8395, 2.0128], prtCenter: [1.2655, 0.9598, 0.6333],
  p2dR: [1.04, -0.02, -0.02], p2dG: [-0.03, 1.06, -0.03], p2dB: [-0.02, -0.04, 1.06],
  displayGain: [1.539, 1.451, 1.242],
};

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = `
varying vec2 vUv;
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uFrame;
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
float hash13(vec3 p){ vec3 a = fract(p * 0.1031); float d = dot(a, a.zyx + 31.32); vec3 b = a + d; return fract((b.x + b.y) * b.z); }
vec2 weaved(vec2 uv){
  float f = uFrame, ff = mod(floor(f), 1024.0);
  float sx = sin(f * 0.473) * 0.55 + sin(f * 0.211 + 1.7) * 0.45;
  float sy = sin(f * 0.379 + 0.8) * 0.6 + sin(f * 0.157 + 4.1) * 0.4;
  vec2 j = vec2(hash13(vec3(ff, 1.7, 9.1)), hash13(vec3(ff, 6.3, 2.9))) - 0.5;
  return uv + uTexel * (vec2(sx, sy) + j * 0.7) * weave;
}
vec3 sceneExposure(vec2 uv){
  vec3 lin = max(texture2D(uSrc, uv).rgb, 0.0);
  return pow(max(lin / 0.18, 1e-7), vec3(inputGamma)) * 0.18 * exp2(exposure + plate);
}`;

const EXTRACT = `
void main(){
  vec2 base = weaved(vUv);
  vec3 sum = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) sum += min(sceneExposure(base + uTexel * (vec2(float(x), float(y)) - 1.5)), 64.0);
  vec3 lin = sum / 16.0;
  gl_FragColor = vec4(lin * smoothstep(halThreshold, halThreshold + halSoftness, dot(lin, LUM)), 1.0);
}`;

const BLUR = `
uniform sampler2D uTex; uniform vec2 uStep;
void main(){
  float sigma = halRadius * 2.6, k = -0.5 / (sigma * sigma);
  vec3 sum = vec3(0.0); float wsum = 0.0;
  for (int i = -24; i <= 24; i++) { float w = exp(k * float(i * i)); sum += texture2D(uTex, vUv + uStep * float(i)).rgb * w; wsum += w; }
  gl_FragColor = vec4(sum / wsum, 1.0);
}`;

const DEVELOP = `
uniform sampler2D uHalo; uniform vec2 uRes;
vec3 pow10(vec3 x){ return exp(x * 2.302585093); }
vec3 hd(vec3 logE, vec3 dmin, vec3 amp, vec3 slope, vec3 center){ return dmin + amp / (pow10(-(logE - center) * slope) + 1.0); }
vec3 gauss3(vec2 c, float t){
  float u1 = max(hash13(vec3(c, t)), 1e-6), u2 = hash13(vec3(c.x + 7.31, c.y + 11.07, t + 3.71));
  float u3 = max(hash13(vec3(c.x + 2.97, c.y + 5.41, t + 7.93)), 1e-6), u4 = hash13(vec3(c.x + 9.13, c.y + 1.83, t + 13.57));
  float r1 = sqrt(-2.0 * log(u1)), r2 = sqrt(-2.0 * log(u3));
  return vec3(r1 * cos(u2 * 6.2831853), r1 * sin(u2 * 6.2831853), r2 * cos(u4 * 6.2831853));
}
vec3 toSrgb(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec2 uv = weaved(vUv);
  vec3 E = sceneExposure(uv) + texture2D(uHalo, uv).rgb * halColor * halStrength;

  float peak = max(max(E.r, E.g), E.b);
  float stops = log2(max(peak / 0.18, 1e-6));
  E = mix(E, vec3(peak), clamp(smoothstep(2.0, 6.5, stops) * highlightBurn, 0.0, 1.0));
  vec3 hueRef = E;

  E = max(vec3(dot(E, d2fR), dot(E, d2fG), dot(E, d2fB)), 1e-6);
  vec3 dNeg = hd(log(E) / 2.302585093, negDmin, negAmp, negSlope, negCenter);

  float t = mod(floor(uFrame), 1024.0);
  vec2 px = vUv * uRes / max(grainSize, 0.5), cell = floor(px), f = fract(px), w = f * f * (3.0 - 2.0 * f);
  vec3 n = mix(mix(gauss3(cell, t), gauss3(cell + vec2(1.0, 0.0), t), w.x), mix(gauss3(cell + vec2(0.0, 1.0), t), gauss3(cell + vec2(1.0, 1.0), t), w.x), w.y);
  vec3 gx = (dNeg - grainDensityCenter) * grainDensityWidth;
  dNeg += mix(vec3(n.x), n, grainSaturation) * exp(-gx * gx) * grainChannel * grainStrength * 0.018;

  float flick = (hash13(vec3(t, 3.3, 5.7)) - 0.5) * flicker * 0.05;
  vec3 lights = printLights + printExposure * 0.301 + vec3(1.0, 0.0, -1.0) * printWarmth * 0.06 + flick;
  vec3 dPrint = hd(lights - dNeg, prtDmin, prtAmp, prtSlope, prtCenter);
  vec3 c = pow10(prtDmin - dPrint) * displayGain;
  c = vec3(dot(c, p2dR), dot(c, p2dG), dot(c, p2dB));

  float lt = dot(c, LUM);
  float chroma = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  float purity = clamp(chroma / max(lt + chroma, 1e-5), 0.0, 1.0);
  float hw = clamp(hueRestore * smoothstep(0.5, 1.0, purity), 0.0, 1.0);
  float cm = (c.r + c.g + c.b) / 3.0, rm = (hueRef.r + hueRef.g + hueRef.b) / 3.0;
  vec3 oc = c - cm, rc = hueRef - rm;
  float mag = max(length(oc), 1e-6);
  vec3 dir = mix(oc / mag, rc / max(length(rc), 1e-6), hw);
  c = vec3(cm) + dir / max(length(dir), 1e-6) * mag;

  c = max(c, 0.0) * exp2(2.0 * brightness);
  c = pow(c / 0.18, vec3(max(contrast + 1.0, 0.05))) * 0.18;
  gl_FragColor = vec4(toSrgb(c), 1.0);
}`;

export function createFilm(renderer, params = {}) {
  const P = { ...FILM, ...params };
  const shared = {};
  for (const [k, v] of Object.entries(P)) shared[k] = { value: Array.isArray(v) ? new THREE.Vector3(...v) : v };
  const decl = Object.entries(P).map(([k, v]) => `uniform ${Array.isArray(v) ? "vec3" : "float"} ${k};`).join("\n");
  const material = (body, extra) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: `${decl}\n${COMMON}\n${body}`, depthTest: false, depthWrite: false,
    uniforms: { ...shared, uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFrame: { value: 0 }, ...extra },
  });
  const mExtract = material(EXTRACT, {});
  const mBlur = material(BLUR, { uTex: { value: null }, uStep: { value: new THREE.Vector2() } });
  const mDevelop = material(DEVELOP, { uHalo: { value: null }, uRes: { value: new THREE.Vector2() } });

  const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const rtScene = new THREE.WebGLRenderTarget(2, 2, { ...opts, depthBuffer: true, samples: 4 });
  const haloA = new THREE.WebGLRenderTarget(2, 2, opts), haloB = new THREE.WebGLRenderTarget(2, 2, opts);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mExtract);
  quad.frustumCulled = false;
  const qScene = new THREE.Scene().add(quad), qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(qScene, qCam); };

  let frame = 0, clock = 0, frozen = false;
  return {
    params: P,
    setSize(w, h) {
      rtScene.setSize(w, h);
      const hw = Math.max(1, Math.round(w / 4)), hh = Math.max(1, Math.round(h / 4));
      haloA.setSize(hw, hh); haloB.setSize(hw, hh);
      for (const m of [mExtract, mBlur, mDevelop]) m.uniforms.uTexel.value.set(1 / w, 1 / h);
      mDevelop.uniforms.uRes.value.set(w, h);
    },
    freeze(v) { frozen = v; },
    render(scene, camera, dt) {
      if (!frozen) { clock += dt; while (clock >= 1 / 24) { clock -= 1 / 24; frame++; } }      // film frames at 24 fps
      for (const [k, v] of Object.entries(P)) Array.isArray(v) ? shared[k].value.fromArray(v) : (shared[k].value = v);
      for (const m of [mExtract, mBlur, mDevelop]) { m.uniforms.uFrame.value = frame; m.uniforms.uSrc.value = rtScene.texture; }
      renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
      pass(mExtract, haloA);
      mBlur.uniforms.uTex.value = haloA.texture; mBlur.uniforms.uStep.value.set(1 / haloA.width, 0); pass(mBlur, haloB);
      mBlur.uniforms.uTex.value = haloB.texture; mBlur.uniforms.uStep.value.set(0, 1 / haloA.height); pass(mBlur, haloA);
      mDevelop.uniforms.uHalo.value = haloA.texture; pass(mDevelop, null);
    },
  };
}
