// Lab panel: live controls over the film chain and the scene's light levels. L shows/hides it
// (or open the page with ?lab). Double-click a slider to put it back; "Original" restores everything.
const FILM = [
  ["exposure", -12, 4, 0.01], ["plate", -4, 4, 0.01], ["inputGamma", 0.5, 1.5, 0.005],
  ["grainStrength", 0, 3, 0.01], ["grainSize", 0.5, 4, 0.01], ["grainSaturation", 0, 1, 0.01],
  ["halStrength", 0, 1, 0.005], ["halThreshold", 0, 1, 0.005], ["halRadius", 0.5, 3, 0.01],
  ["printExposure", -1, 1, 0.005], ["printWarmth", -1, 1, 0.005],
  ["highlightBurn", 0, 1, 0.01], ["hueRestore", 0, 1, 0.01], ["weave", 0, 2, 0.01], ["flicker", 0, 1, 0.01],
  ["brightness", -1, 1, 0.01], ["contrast", -1, 1, 0.01],
];
const SCENE = [["neon", 0, 4, 0.01], ["bulbs", 0, 4, 0.01], ["cowork", 0, 6, 0.01], ["night", 0, 6, 0.01], ["signTilt", -20, 20, 0.1]];

const css = `
#lab { position: fixed; top: 12px; right: 12px; z-index: 10; width: 330px; max-height: calc(100vh - 24px); overflow: auto; box-sizing: border-box;
  background: rgba(12,12,14,.92); color: #e8e8ea; font: 11px/1.3 ui-monospace, Menlo, monospace; padding: 12px 14px 14px; border-radius: 6px; }
#lab[hidden] { display: none; }
#lab h4 { margin: 14px 0 6px; font: inherit; color: #8d8d95; text-transform: uppercase; letter-spacing: .08em; }
#lab h4:first-child { margin-top: 0; }
#lab label { display: grid; grid-template-columns: 120px 1fr 48px; gap: 8px; align-items: center; height: 22px; }
#lab label.changed span { color: #ffec40; }
#lab input { width: 100%; margin: 0; accent-color: #e8e8ea; }
#lab output { text-align: right; font-variant-numeric: tabular-nums; }
#lab .actions { display: flex; gap: 8px; margin-top: 14px; }
#lab button { flex: 1; background: #26262b; color: inherit; border: 0; font: inherit; padding: 7px 0; border-radius: 3px; cursor: pointer; }
#lab button:hover { background: #33333a; }`;

export function createLab({ film, levels, onLevels, hidden = true, scene = SCENE }) {
  document.head.appendChild(Object.assign(document.createElement("style"), { textContent: css }));
  const el = Object.assign(document.createElement("div"), { id: "lab", hidden });
  const refresh = [];
  const group = (title, target, items, after) => {
    const original = { ...target };
    el.append(Object.assign(document.createElement("h4"), { textContent: title }));
    for (const [name, min, max, step] of items) {
      const l = document.createElement("label"), r = Object.assign(document.createElement("input"), { type: "range", min, max, step }), out = document.createElement("output");
      const set = v => { target[name] = v; after && after(); refresh.forEach(f => f()); };
      r.addEventListener("input", () => set(+r.value));
      r.addEventListener("dblclick", () => set(original[name]));
      refresh.push(() => { r.value = target[name]; out.textContent = (+target[name]).toFixed(step < 0.01 ? 3 : 2); l.classList.toggle("changed", target[name] !== original[name]); });
      l.append(Object.assign(document.createElement("span"), { textContent: name }), r, out);
      el.append(l);
    }
    return () => { Object.assign(target, original); after && after(); };
  };
  const resetScene = group("Escena", levels, scene, onLevels), resetFilm = group("Película", film, FILM);
  const actions = Object.assign(document.createElement("div"), { className: "actions" });
  const reset = Object.assign(document.createElement("button"), { textContent: "Original" });
  reset.addEventListener("click", () => { resetScene(); resetFilm(); refresh.forEach(f => f()); });
  const copy = Object.assign(document.createElement("button"), { textContent: "Copiar JSON" });
  copy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(JSON.stringify({ levels, film }, null, 2));
    copy.textContent = "Copiado"; setTimeout(() => { copy.textContent = "Copiar JSON"; }, 1200);
  });
  actions.append(reset, copy); el.append(actions);
  document.body.append(el);
  addEventListener("keydown", e => { if (e.key.toLowerCase() === "l" && !e.metaKey && !e.ctrlKey) el.hidden = !el.hidden; });
  refresh.forEach(f => f());
}
