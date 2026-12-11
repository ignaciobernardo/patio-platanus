// Shared by the pages: live film grain over a stage, and a picture that leans a little toward the pointer.
export function grain(canvas) {
  const g = canvas.getContext("2d"); let img, px;
  const size = () => {                                         // grain about 1.5 screen pixels wide, capped so it stays cheap
    const k = Math.min(1, 1280 / innerWidth) / 1.5 * Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(2, innerWidth * k | 0); canvas.height = Math.max(2, innerHeight * k | 0);
    img = g.createImageData(canvas.width, canvas.height); px = new Uint32Array(img.data.buffer); draw();
  };
  const draw = () => {
    for (let i = 0; i < px.length; i++) { const n = 128 + (Math.random() + Math.random() - 1) * 90 | 0; px[i] = 0xff000000 | n << 16 | n << 8 | n; }
    g.putImageData(img, 0, 0);
  };
  size(); addEventListener("resize", size);
  return draw;
}
export function run({ videos, canvas, lean = 1 }) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)"), draw = grain(canvas);
  const ptr = { x: 0, y: 0 }, pos = { x: 0, y: 0, vx: 0, vy: 0 };
  addEventListener("pointermove", e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  document.addEventListener("pointerout", e => { if (!e.relatedTarget) ptr.x = ptr.y = 0; });
  let last = performance.now(), acc = 0;
  const tick = now => {
    requestAnimationFrame(tick);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (calm.matches) { for (const v of videos) { v.pause && v.pause(); v.style.translate = ""; } return; }
    for (const v of videos) if (v.play && v.paused) v.play().catch(() => {});
    acc += dt; if (acc >= 1 / 24) { acc %= 1 / 24; draw(); }
    pos.vx += ((ptr.x - pos.x) * 5.5 - pos.vx * 7.5) * dt; pos.vy += ((ptr.y - pos.y) * 5.5 - pos.vy * 7.5) * dt;
    pos.x += pos.vx * dt; pos.y += pos.vy * dt;
    for (const v of videos) v.style.translate = `${(-pos.x * 2.4 * lean).toFixed(3)}% ${(-pos.y * 2.0 * lean).toFixed(3)}%`;
  };
  requestAnimationFrame(tick);
}
