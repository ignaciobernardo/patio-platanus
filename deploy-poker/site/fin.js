// What the sign-up sheet does once it is signed: plays an ending rendered in Blender (blender/finales.py, packed by tools/fin.py)
// over the still, and keeps the visitor's ink on the paper while the paper moves.
//   const fin = await cargar(1, "../fin/");            the frames (JPEG, one after another), the page's surface frame by frame
//   const tinta = pintar(piezasDeTinta);               what the visitor wrote, drawn flat like the form
//   await reproducir(fin, { marco, tinta, alEmpezar }) resolves when the last frame is on screen
// The frames only cover the region that changes, and each one only the rectangle that differs from the still; they are drawn
// in a canvas laid exactly over that part of the still, clear wherever the still itself shows.
// The ink is a second canvas above it, multiplied like ink: a mesh that follows the paper (hidden where the paper turns
// its back or something covers it), blurred along its motion and out of focus like the render is.

export async function cargar(n, base) {
  const meta = await (await fetch(`${base}fin${n}.json?v=12141739`)).json();
  // (both end in .bin: a name the CDN in front of the site keeps at its edge; with another ending every visitor fetched the frames from the origin)
  const [pack, pista] = await Promise.all([fetch(`${base}fin${n}_cuadros.bin?v=12141739`).then(r => r.blob()), fetch(`${base}fin${n}_pista.bin?v=12141739`).then(r => r.arrayBuffer())]);
  const final = new Image(); final.src = `${base}fin${n}.jpg?v=12141739`; final.decode().catch(() => {});
  return { n, meta, pack, pista: new Int16Array(pista), final };
}

// The visitor's ink, flat: a canvas the size of the page (420 x 594 units), white where nothing is written.
// piezas: [{ tipo: "texto" | "marca" | "firma", r: [x, y, w, h], texto }], in page units, as the form lays them out.
export const TW = 2048, TH = 2048;                             // powers of two, so the ink can blur with mip levels; as fine as a sharp screen shows the page
export function pintar(piezas, { color = "#1a2a78", letra = '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive' } = {}) {
  const c = document.createElement("canvas"); c.width = TW; c.height = TH;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, TW, TH); g.scale(TW / 420, TH / 594);
  g.fillStyle = g.strokeStyle = color; g.textBaseline = "middle";
  for (const { tipo, r: [x, y, w, h], texto } of piezas) {
    g.save(); g.beginPath(); g.rect(x, y - 6, w, h + 12); g.clip();
    if (tipo === "texto") { g.font = `400 19px ${letra}`; g.fillText(texto, x + 4.4, y + 8 + (h - 8) / 2 + 1); }
    else if (tipo === "firma") {
      g.font = `400 25px ${letra}`; const an = g.measureText(texto).width;
      g.translate(x + 26.4 + an / 2, y + (h - 2) / 2 - 2); g.rotate(-4 * Math.PI / 180); g.fillText(texto, -an / 2, 1);
    } else {                                                   // the ring round a chosen option
      g.restore(); g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(-3 * Math.PI / 180); g.lineWidth = 2;
      g.beginPath(); g.ellipse(0, 0, w / 2 + 2, h / 2, 0, 0, 2 * Math.PI); g.stroke();
    }
    g.restore();
  }
  return c;
}

const VS = `attribute vec3 a, b; attribute vec2 uv; uniform float k; uniform vec4 caja; uniform float foco, borra; varying vec2 v; varying float lod;
void main() { vec3 p = mix(a, b, k); v = uv;
  lod = log2(max(1.0, borra * abs(p.z - foco) / p.z));
  gl_Position = vec4((p.x - caja.x) / (caja.z - caja.x) * 2.0 - 1.0, 1.0 - (p.y - caja.y) / (caja.w - caja.y) * 2.0, p.z / 1.7 * 2.0 - 1.0, 1.0); }`;
const FS = `precision mediump float; uniform sampler2D t; uniform float peso; varying vec2 v; varying float lod;
void main() { gl_FragColor = vec4((1.0 - texture2D(t, v, lod - 0.75).rgb) * peso, 1.0); }`;   // (a little sharper than the mip the card would pick: the strokes are thin)

function tintero(canvas, fin, tinta) {
  const { meta, pista } = fin, gl = canvas.getContext("webgl", { alpha: false, depth: true, antialias: false });
  if (!gl) return null;
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const U = n => gl.getUniformLocation(pr, n), A = n => gl.getAttribLocation(pr, n), nvt = meta.nv + meta.nt, paso = nvt * 3;
  // every frame's vertices as floats: x, y over the whole picture, distance to the camera in metres
  const pos = new Float32Array(pista.length);
  for (let i = 0; i < pista.length; i += 3) { pos[i] = pista[i] / 8192; pos[i + 1] = pista[i + 1] / 8192; pos[i + 2] = pista[i + 2] / 20000; }
  const bufA = gl.createBuffer(), bufB = gl.createBuffer(), bufUV = gl.createBuffer(), idx = gl.createBuffer();
  const uv = new Float32Array(nvt * 2); uv.set(meta.uv);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufUV); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW); gl.enableVertexAttribArray(A("uv")); gl.vertexAttribPointer(A("uv"), 2, gl.FLOAT, false, 0, 0);
  const tris = new Uint16Array([...meta.tri, ...meta.tapa]); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tris, gl.STATIC_DRAW);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, tinta); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform4f(U("caja"), ...meta.caja); gl.uniform1f(U("foco"), meta.foco);
  // out of focus: the circle of confusion of the render's lens (45 mm at f/2.8), in texels of the ink
  gl.uniform1f(U("borra"), 0.5 * (0.045 * 0.045 / (2.8 * (meta.foco - 0.045))) / 0.036 * TW / 0.25);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.frontFace(gl.CCW); gl.clearColor(1, 1, 1, 1);
  const lado = (buf, nombre, f) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, pos.subarray(f * paso, (f + 1) * paso), gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(A(nombre)); gl.vertexAttribPointer(A(nombre), 3, gl.FLOAT, false, 0, 0); };
  const quieto = (f, g) => { for (let i = f * paso, j = g * paso, e = i + paso; i < e; i++, j++) if (pista[i] !== pista[j]) return false; return true; };
  let muestras = 6;                                            // how many times the moving ink is drawn per frame, for its blur
  dibuja.aliviar = () => { muestras = Math.max(1, muestras >> 1); };                           // a machine that cannot keep up gets less blur, not a slower film
  return dibuja;
  function dibuja(f, conTapa = true) {                         // frame f: the shutter is open half a frame around it, like the render's. conTapa false: nothing lies on the page
    const antes = Math.max(0, f - 1), despues = Math.min(meta.n - 1, f + 1), fijo = quieto(f, antes) && quieto(f, despues), M = fijo ? 1 : muestras;
    gl.viewport(0, 0, canvas.width, canvas.height); gl.colorMask(true, true, true, true); gl.clear(gl.COLOR_BUFFER_BIT);
    lado(bufA, "a", f);
    for (let s = 0; s < M; s++) {
      const o = fijo ? 0 : ((s + 0.5) / M - 0.5) * 0.5;
      lado(bufB, "b", o < 0 ? antes : despues); gl.uniform1f(U("k"), Math.abs(o)); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.colorMask(false, false, false, false);             // everything hides what is behind it
      gl.drawElements(gl.TRIANGLES, conTapa ? tris.length : meta.tri.length, gl.UNSIGNED_SHORT, 0);
      gl.colorMask(true, true, true, false); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);                 // the ink shows on the printed side only
      gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT); gl.blendFunc(gl.ONE, gl.ONE); gl.uniform1f(U("peso"), 1 / M);
      gl.drawElements(gl.TRIANGLES, meta.tri.length, gl.UNSIGNED_SHORT, 0);
    }
  }
}

// Plays the ending inside `marco` (the box the still fills). Resolves once the last frame is showing, with { caja, cine, lienzo,
// dibuja, fundir, limpiar, quitar }: the caller puts the ending's own still under it, fades the film out and removes the box.
// alCuadro(f) is called with every frame as it goes on screen. hasta: the frame it stops at (the last one unless said).
export function reproducir(fin, { marco, tinta, alEmpezar = () => {}, alCuadro = () => {}, desde = 0, hasta = Infinity }) {
  const { meta, pack } = fin, [x0, y0, x1, y1] = meta.caja;
  const caja = document.createElement("div");
  Object.assign(caja.style, { position: "absolute", left: x0 * 100 + "%", top: y0 * 100 + "%", width: (x1 - x0) * 100 + "%", height: (y1 - y0) * 100 + "%", pointerEvents: "none" });
  const cine = Object.assign(document.createElement("canvas"), { width: meta.w, height: meta.h }), lienzo = document.createElement("canvas");
  // the ink is drawn as fine as the screen shows it, so taking over from the form's own ink is not seen (up to what a phone or a desktop can hold)
  const tope = matchMedia("(pointer: coarse)").matches ? 3072 : 4096, ancho = Math.min(tope, Math.max(meta.w, Math.round(marco.clientWidth * (x1 - x0) * Math.min(3, devicePixelRatio || 1))));
  lienzo.width = ancho; lienzo.height = Math.round(ancho * meta.h / meta.w);
  for (const c of [cine, lienzo]) Object.assign(c.style, { position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 1, mixBlendMode: "normal", pointerEvents: "none" });   // (said in full: the page may style its canvases, as the film grain's)
  lienzo.style.mixBlendMode = "multiply"; caja.append(cine, lienzo);
  const g = cine.getContext("2d"), dibuja = tinta ? tintero(lienzo, fin, tinta) : null;
  if (!dibuja) lienzo.remove();
  const listos = new Map(), pedidos = new Set();
  const pide = i => {
    if (i < 0 || i >= meta.n || pedidos.has(i)) return;
    pedidos.add(i);
    if (!meta.rects[i][2]) listos.set(i, null);                // nothing differs from the still in this frame
    else createImageBitmap(pack.slice(meta.cortes[i], meta.cortes[i + 1], "image/jpeg")).then(b => listos.set(i, b));
  };
  for (let i = desde; i < desde + 8; i++) pide(i);
  return new Promise(ok => {
    let t0 = 0, puesto = -1; const T = 1000 / meta.fps, fin_ = Math.min(meta.n - 1, hasta);
    const paso = ahora => {
      if (!t0) { if (!listos.has(desde)) return requestAnimationFrame(paso); t0 = ahora; marco.append(caja); }
      let f = Math.min(fin_, desde + Math.floor((ahora - t0) / T));
      if (f > puesto + 2 && puesto > 0 && dibuja) dibuja.aliviar();                         // two frames late: drawing the ink is what takes long
      if (f > puesto + 1 || (f === puesto + 1 && !listos.has(f))) { f = puesto + 1; t0 = ahora - (f - desde) * T; }   // one frame at a time: after a pause, or while a frame is still being decoded, time waits for it
      for (let i = f; i < f + 8; i++) pide(i);
      if (f > puesto && listos.has(f)) {
        const b = listos.get(f); g.clearRect(0, 0, meta.w, meta.h); if (b) g.drawImage(b, meta.rects[f][0], meta.rects[f][1]);
        if (dibuja) dibuja(f);
        for (const [i, v] of listos) if (i < f) { if (v) v.close(); listos.delete(i); }
        if (puesto < 0) alEmpezar();
        puesto = f; alCuadro(f);
      }
      if (puesto < fin_) return requestAnimationFrame(paso);
      // fundir: the film fades out over whatever is under it. Each canvas fades by itself, never their box: a box that is not
      // fully opaque is painted as a group of its own, and inside it the ink layer (white, made to be multiplied over the
      // picture) has nothing to multiply and shows as a white sheet.
      const fundir = ms => new Promise(listo => {
        for (const c of [cine, lienzo]) c.style.transition = `opacity ${ms}ms`;
        requestAnimationFrame(() => { for (const c of [cine, lienzo]) c.style.opacity = 0; setTimeout(listo, ms + 20); });
      });
      ok({ caja, cine, lienzo: dibuja ? lienzo : null, dibuja, fundir, limpiar: () => g.clearRect(0, 0, meta.w, meta.h), quitar: () => { for (const v of listos.values()) if (v) v.close(); caja.remove(); } });
    };
    requestAnimationFrame(paso);
  });
}
