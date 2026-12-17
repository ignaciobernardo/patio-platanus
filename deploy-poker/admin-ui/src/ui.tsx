// Piezas chicas del admin: formato, los estados de cada inscripción con su color, íconos, menús anclados, avisos y diálogos.
// Vienen de la plataforma de amigos (que las trajo de psicologos), sobre Beautiful UI.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Fila } from "./api";

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
/** "14 dic, 17:40" */
export function fechaHora(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getDate()} ${MESES[d.getMonth()]}, ${hm(d)}`;
}
/** "recién", "hace 5 min", "hace 3 h", "ayer", y si no, la fecha. */
export function hace(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "recién";
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  if (s < 172800) return "ayer";
  return fechaHora(iso);
}
export const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? nombre;
export const hrefLinkedin = (v: string) => { const u = /^https?:\/\//i.test(v) ? v : "https://" + v.replace(/^\/+/, ""); return /^https?:\/\/([\w-]+\.)*linkedin\.com(\/|$)/i.test(u) ? u : null; };
export const NIVELES: Record<string, string> = { "nunca jugué": "Nunca jugué", beginner: "Beginner", medium: "Medium", pro: "Pro" };
export const mayus = (s: string) => s.split(",").map((r) => r.trim()).filter(Boolean).map((r) => r[0].toLocaleUpperCase("es") + r.slice(1)).join(", ");

// ---------------------------------------------------------------------------
// Los estados de una inscripción, como se leen y con su color
// ---------------------------------------------------------------------------
export type Tono = "gris" | "verde" | "rojo" | "naranjo" | "azul";
const COLOR: Record<Tono, string> = { gris: "var(--ink-3)", verde: "var(--green)", rojo: "var(--red)", naranjo: "var(--orange)", azul: "var(--accent)" };
export type Lectura = { texto: string; tono: Tono; detalle?: string };

export const decision = (f: Fila): Lectura =>
  f.estado === "aprobado" ? { texto: "Aprobado", tono: "verde" } : f.estado === "rechazado" ? { texto: "No quedó", tono: "rojo" } : { texto: "Por revisar", tono: "gris" };

export const correoDecision = (f: Fila): Lectura | null =>
  !f.estado ? null
  : f.admision === "puerta" ? { texto: "Agregado en la puerta", tono: "gris" }
  : f.admision === "pendiente" ? { texto: "Enviando", tono: "naranjo" }
  : f.admision === "enviado" ? { texto: "Enviado", tono: "azul", detalle: fechaHora(f.admision_fecha) }
  : f.admision === "error" ? { texto: "Error", tono: "rojo", detalle: f.admision_detalle }
  : { texto: "Sin enviar", tono: "gris" };

export const asistencia = (f: Fila): Lectura | null =>
  f.estado !== "aprobado" || f.admision !== "enviado" ? null
  : f.asistencia === "confirmado" ? { texto: "Confirmó", tono: "verde", detalle: fechaHora(f.asistencia_fecha) }
  : f.asistencia === "no_va" ? { texto: "No va", tono: "rojo", detalle: fechaHora(f.asistencia_fecha) }
  : f.asistencia === "vencido" ? { texto: "No confirmó a tiempo", tono: "naranjo", detalle: `venció el ${fechaHora(f.confirmar_hasta)}` }
  : f.confirmar_hasta ? { texto: "Esperando", tono: "gris", detalle: `hasta el ${fechaHora(f.confirmar_hasta)}${f.recordatorios ? ` · ${f.recordatorios} ${f.recordatorios === 1 ? "recordatorio" : "recordatorios"}` : ""}` }
  : { texto: "Sin pedido de confirmación", tono: "gris" };

const AVISOS: Record<string, Lectura> = {
  "": { texto: "Pendiente", tono: "naranjo" }, enviado: { texto: "Enviada", tono: "azul" }, error: { texto: "Error", tono: "rojo" },
  repetido: { texto: "Ya la tenía (repetida)", tono: "gris" }, puerta: { texto: "Agregado en la puerta", tono: "gris" }, anterior: { texto: "No enviada (anterior)", tono: "gris" },
};
export const confirmacion = (f: Fila): Lectura => ({ ...(AVISOS[f.aviso] ?? { texto: f.aviso, tono: "gris" as Tono }), ...(f.aviso === "error" && f.aviso_detalle ? { detalle: f.aviso_detalle } : {}) });

export function Estado({ lectura, conDetalle = false }: { lectura: Lectura | null; conDetalle?: boolean }) {
  if (!lectura) return <span className="records-muted">—</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2" title={lectura.detalle || undefined}>
      <span className="size-[7px] shrink-0 rounded-full" style={{ background: COLOR[lectura.tono] }} />
      <span className="truncate">{lectura.texto}</span>
      {conDetalle && lectura.detalle && <span className="truncate text-ink-3">{lectura.detalle}</span>}
    </span>
  );
}

const MARCAS = ["oklch(0.62 0.17 255)", "oklch(0.66 0.15 160)", "oklch(0.64 0.17 25)", "oklch(0.6 0.17 280)", "oklch(0.7 0.15 60)", "oklch(0.68 0.16 130)", "oklch(0.62 0.16 320)"];
export const colorPersona = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return MARCAS[h % MARCAS.length]; };
export const iniciales = (nombre: string) => { const xs = nombre.split(/\s+/).filter(Boolean); return ((xs[0]?.[0] ?? "") + (xs[1]?.[0] ?? "")).toUpperCase() || "?"; };
export function Marca({ nombre, semilla, size = 22 }: { nombre: string; semilla: string; size?: number }) {
  return <span className="inline-flex shrink-0 items-center justify-center rounded-[6px] font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.43, background: colorPersona(semilla) }}>{iniciales(nombre)}</span>;
}

// ---------------------------------------------------------------------------
// Íconos (trazo simple, 24×24), de la plataforma de amigos más unos pocos propios
// ---------------------------------------------------------------------------
export function Icono({ children, size = 15, className = "" }: { children: React.ReactNode; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {children}
    </svg>
  );
}
export const G = {
  persona: <g><circle cx="12" cy="8" r="4" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></g>,
  personas: <g><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></g>,
  correo: <g><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></g>,
  estado: <g><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /></g>,
  calendario: <g><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M8 3v4M16 3v4M3 10h18" /></g>,
  texto: <path d="M4 6h16M4 12h10M4 18h7" />,
  link: <g><path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" /><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1" /></g>,
  flecha: <path d="M9 6l6 6-6 6" />,
  abajo: <path d="m6 9 6 6 6-6" />,
  orden: <path d="M12 5v14M5 12l7 7 7-7" />,
  check: <path d="M20 6 9 17l-5-5" />,
  cerrar: <path d="M6 6l12 12M18 6 6 18" />,
  copiar: <g><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></g>,
  buscar: <g><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></g>,
  basura: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />,
  luna: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  sol: <g><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></g>,
  salir: <g><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l5-5-5-5M15 12H3" /></g>,
  descargar: <g><path d="M12 4v11M7 10l5 5 5-5" /><path d="M5 20h14" /></g>,
  enviar: <g><path d="M21 3 10 14" /><path d="m21 3-7 18-4-7-7-4z" /></g>,
  ojo: <g><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></g>,
  reloj: <g><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></g>,
  volver: <g><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></g>,
  carta: <g><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M9 8h.01M15 16h.01" /></g>,
  ficha: <g><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" /></g>,
};

// ---------------------------------------------------------------------------
// Menú anclado a un botón (se cierra al hacer clic afuera o con esc)
// ---------------------------------------------------------------------------
export function MenuAnclado({ ancla, onCerrar, ancho, alinear = "izq", children }: { ancla: HTMLElement; onCerrar: () => void; ancho: number; alinear?: "izq" | "der"; children: React.ReactNode }) {
  const r = ancla.getBoundingClientRect();
  const ref = useRef<HTMLDivElement>(null);
  const [arriba, setArriba] = useState(false);
  useLayoutEffect(() => { const h = ref.current?.offsetHeight ?? 0; setArriba(r.bottom + 6 + h > window.innerHeight - 8 && r.top - 6 - h > 8); }, [r.bottom, r.top]);
  useEffect(() => {
    const fuera = (e: PointerEvent) => { const t = e.target as Element; if (!ancla.contains(t) && !t.closest("[data-menu]")) onCerrar(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onCerrar(); } };
    document.addEventListener("pointerdown", fuera); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("keydown", esc, true); };
  }, [ancla, onCerrar]);
  const left = alinear === "der" ? Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8)) : Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8));
  return createPortal(
    <div ref={ref} data-menu className="fixed z-50 max-h-[70vh] overflow-y-auto rounded-[12px] bg-surface p-1 shadow-overlay"
      style={{ ...(arriba ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }), left, width: ancho, animation: "pop-in 160ms cubic-bezier(0.23,1,0.32,1) both", transformOrigin: `${arriba ? "bottom" : "top"} ${alinear === "der" ? "right" : "left"}` }}>
      {children}
    </div>,
    document.body,
  );
}
export function FilaMenu({ onClick, href, children }: { onClick?: () => void; href?: string; children: React.ReactNode }) {
  const clase = "relative z-10 flex h-8 w-full min-w-0 items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] text-ink";
  return href ? <a data-menu-row href={href} target="_blank" rel="noopener" onClick={onClick} className={clase}>{children}</a> : <button type="button" data-menu-row onClick={onClick} className={clase}>{children}</button>;
}

/** Un dato de la ficha: etiqueta chica a la izquierda, valor a la derecha. */
export function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-8 grid-cols-[132px_minmax(0,1fr)] items-center gap-3">
      <span className="truncate text-[12.5px] text-ink-3">{etiqueta}</span>
      <div className="flex min-w-0 items-center text-[13px] text-ink">{children}</div>
    </div>
  );
}
export function Seccion({ titulo, extra, children }: { titulo: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex h-7 items-center justify-between gap-3">
        <h3 className="text-[12.5px] font-medium text-ink-3">{titulo}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

export const boton = "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-hover-2 hover:text-ink disabled:pointer-events-none disabled:opacity-50";
export const botonFuerte = "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-ink px-3 text-[13px] font-medium text-canvas transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-50";
export const botonPeligro = "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium text-red transition-colors hover:bg-red-tint disabled:pointer-events-none disabled:opacity-50";

/** Aviso que se va solo, abajo al centro. */
export function useAviso() {
  const [aviso, setAviso] = useState<{ texto: string; error?: boolean } | null>(null);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  const mostrar = useCallback((texto: string, error = false) => {
    setAviso({ texto, error }); clearTimeout(t.current);
    t.current = setTimeout(() => setAviso(null), error ? 6000 : 3200);
  }, []);
  const nodo = aviso
    ? createPortal(
        <div role="status" className={`fixed bottom-5 left-1/2 z-[70] max-w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-[10px] px-3.5 py-2 text-[13px] font-medium shadow-overlay ${aviso.error ? "bg-red text-white" : "bg-ink text-canvas"}`}
          style={{ animation: "pop-in 180ms cubic-bezier(0.23,1,0.32,1) both" }}>{aviso.texto}</div>,
        document.body)
    : null;
  return { mostrar, nodo };
}

/** Diálogo para confirmar algo que no se deshace (enviar a muchos, borrar). */
export function Dialogo({ titulo, children, accion, peligro, onAceptar, onCerrar, ocupado }: {
  titulo: string; children: React.ReactNode; accion: string; peligro?: boolean; onAceptar: () => void; onCerrar: () => void; ocupado?: boolean;
}) {
  const aceptar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    aceptar.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onCerrar(); } };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [onCerrar]);
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" style={{ animation: "fade-in 160ms both" }} onPointerDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="dialogo-titulo" className="flex max-h-[80vh] w-full max-w-[460px] flex-col gap-4 rounded-[16px] bg-surface p-5 shadow-overlay" style={{ animation: "pop-in 200ms cubic-bezier(0.23,1,0.32,1) both" }}>
        <h2 id="dialogo-titulo" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{titulo}</h2>
        <div className="scroll-fino min-h-0 overflow-y-auto text-[13.5px] leading-[1.55] text-ink-2">{children}</div>
        <div className="flex justify-end gap-2">
          <button type="button" className={boton} onClick={onCerrar}>Cancelar</button>
          <button ref={aceptar} type="button" disabled={ocupado} className={peligro ? `${botonFuerte} !bg-red !text-white` : botonFuerte} onClick={onAceptar}>{accion}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
