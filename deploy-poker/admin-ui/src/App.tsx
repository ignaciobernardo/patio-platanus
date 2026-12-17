// Admin de las inscripciones del Poker Night: la tabla de Beautiful UI (como en psicologos y amigos) con vistas abajo,
// una ficha a la derecha con lo que toca hacer, y los envíos en lote con un diálogo que muestra a quién le llega.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { agregar as agregarApi, hacer as hacerApi, leer, type Accion, type Datos, type Fila, type Respuesta } from "./api";
import Ficha from "./Ficha";
import GlideMenu from "./GlideMenu";
import Tabla, { ordenarFilas, type Columna, type Orden } from "./Tabla";
import {
  Dialogo, Estado, FilaMenu, G, Icono, MenuAnclado, NIVELES, asistencia, boton, confirmacion, correoDecision, decision, hace, hrefLinkedin, mayus, useAviso,
} from "./ui";

type VistaId = "todos" | "revisar" | "aprobados" | "confirmaron" | "sinconfirmar" | "entrada" | "noquedaron" | "eliminados";
const VISTAS: { id: VistaId; titulo: string; filtro: (f: Fila) => boolean }[] = [
  { id: "todos", titulo: "Todos", filtro: (f) => !f.eliminado },
  { id: "revisar", titulo: "Por revisar", filtro: (f) => !f.eliminado && !f.estado },
  { id: "aprobados", titulo: "Aprobados", filtro: (f) => !f.eliminado && f.estado === "aprobado" },
  { id: "confirmaron", titulo: "Confirmaron", filtro: (f) => !f.eliminado && f.estado === "aprobado" && f.asistencia === "confirmado" },
  { id: "sinconfirmar", titulo: "Sin confirmar", filtro: (f) => !f.eliminado && f.estado === "aprobado" && f.origen !== "puerta" && f.asistencia !== "confirmado" },
  { id: "entrada", titulo: "Entrada", filtro: (f) => !f.eliminado && f.estado === "aprobado" },   // the door: everyone approved, and the walk-ins
  { id: "noquedaron", titulo: "No quedaron", filtro: (f) => !f.eliminado && f.estado === "rechazado" },
  { id: "eliminados", titulo: "Eliminados", filtro: (f) => !!f.eliminado },
];
const RANGO: Record<string, number> = { "": 0, aprobado: 1, rechazado: 2 };
const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const enviable = (c: string) => /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/.test(c);
// who a batch reaches: as the service decides it (a deleted row never; an address that already got a decision's email from another row, never)
const sinCorreo = (filas: Fila[], estado: "aprobado" | "rechazado") =>
  filas.filter((f) => !f.eliminado && f.estado === estado && f.admision === "" && enviable(f.correo) && !filas.some((o) => o.id !== f.id && o.correo === f.correo && (o.admision === "pendiente" || o.admision === "enviado")));

export default function App() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const aviso = useAviso();
  useEffect(() => { leer().then(setDatos).catch((e: Error) => setError(e.message)); }, []);
  if (error) return (
    <div className="flex h-dvh flex-col items-center justify-center gap-2 bg-canvas px-6 text-center">
      <p className="text-[15px] font-medium text-ink">No pude cargar las inscripciones.</p>
      <p className="text-[13px] text-ink-3">{error} Recarga la página para intentar de nuevo.</p>
    </div>
  );
  if (!datos) return <Cargando />;
  return <>{<Admin inicial={datos} avisar={aviso.mostrar} />}{aviso.nodo}</>;
}

// Cargador de Beautiful UI (loading-state, variante Drive), como en amigos.
const CHEVRON = Array.from({ length: 9 }, (_, i) => (i % 3 + Math.abs(Math.floor(i / 3) - 1)) * 90);
function Cargando() {
  return (
    <div className="flex h-dvh items-center justify-center bg-canvas" style={{ animation: "fade-in 300ms 200ms both" }}>
      <div role="status" className="flex items-center gap-2.5">
        <span aria-hidden className="grid shrink-0 grid-cols-[repeat(3,4px)] gap-[1.5px]">
          {CHEVRON.map((delay, i) => <span key={i} className="size-[4px] rounded-[1px] bg-ink" style={{ opacity: 0.15, animation: `pixel-on 650ms ease-in-out ${delay}ms infinite` }} />)}
        </span>
        <span className="bg-clip-text text-[13px] font-medium text-transparent" style={{ backgroundImage: "linear-gradient(90deg, var(--ink-3) 35%, var(--ink) 50%, var(--ink-3) 65%)", backgroundSize: "200% 100%", animation: "shimmer-text 1.4s linear infinite" }}>Cargando inscripciones</span>
      </div>
    </div>
  );
}

function useGuardado<T>(clave: string, inicial: T) {
  const [v, setV] = useState<T>(() => { try { return (JSON.parse(localStorage.getItem(clave) || "null") as T) ?? inicial; } catch { return inicial; } });
  useEffect(() => localStorage.setItem(clave, JSON.stringify(v)), [clave, v]);
  return [v, setV] as const;
}

function Admin({ inicial, avisar }: { inicial: Datos; avisar: (t: string, error?: boolean) => void }) {
  const [d, setD] = useState(inicial);
  const [vista, setVista] = useGuardado<VistaId>("poker-vista", "todos");
  const [orden, setOrden] = useGuardado<Orden>("poker-orden", { col: "creado", dir: 1 });
  const [busca, setBusca] = useState("");
  const [foco, setFoco] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [lote, setLote] = useState<"aprobado" | "rechazado" | null>(null);
  const [agregando, setAgregando] = useState(false);
  const cerrarAgregar = useCallback(() => setAgregando(false), []);   // stable: the dialog refocuses its button when this changes
  const enCurso = useRef(0);                                          // arrival taps on their way: the list waits for them

  // the list stays current while emails go out (and when someone else uses the admin)
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && !enCurso.current) leer().then((x) => { if (!enCurso.current) setD(x); }).catch(() => {}); }, 15000);
    return () => clearInterval(t);
  }, []);

  const hacer = useCallback(async (accion: Accion, ids: number[]) => {
    setOcupado(true);
    try {
      const r = await hacerApi(accion, ids); setD(r.datos);
      if (r.aviso) avisar(r.aviso.texto, !!r.aviso.mal);
      if (accion === "borrar") setAbierta(null);
      if (accion === "enviar-aprobado" || accion === "enviar-rechazado" || accion === "enviar-aprobados" || accion === "enviar-rechazados") setTimeout(() => leer().then(setD).catch(() => {}), 2500);
    } catch (e) { avisar((e as Error).message, true); } finally { setOcupado(false); }
  }, [avisar]);

  // the door: the tap shows at once, and the server's answer replaces it when no other tap is on its way
  const marcar = useCallback(async (f: Fila) => {
    const llego = !f.llego; enCurso.current++;
    setD((x) => ({ ...x, filas: x.filas.map((g) => g.id === f.id ? { ...g, llego: llego ? new Date().toISOString() : "", llego_por: llego ? x.yo : "" } : g) }));
    try {
      const r = await hacerApi(llego ? "llego" : "no-llego", [f.id]);
      if (r.aviso?.mal) avisar(r.aviso.texto, true);
      if (enCurso.current === 1) setD(r.datos);
    } catch (e) { avisar(`No se guardó la llegada de ${f.nombre}: ${(e as Error).message}`, true); leer().then(setD).catch(() => {}); }
    finally { enCurso.current--; }
  }, [avisar]);
  const marcarRef = useRef(marcar); marcarRef.current = marcar;
  const agregado = useCallback((r: Respuesta & { id: number }) => {
    setD(r.datos); setAgregando(false); setVista("entrada"); setBusca(""); setFoco(String(r.id));
    if (r.aviso) avisar(r.aviso.texto);
  }, [avisar, setVista]);

  const cuenta = useMemo(() => Object.fromEntries(VISTAS.map((v) => [v.id, d.filas.filter(v.filtro).length])) as Record<VistaId, number>, [d.filas]);
  const filtro = VISTAS.find((v) => v.id === vista)?.filtro ?? VISTAS[0].filtro;
  const columnas = useMemo<Columna<Fila>[]>(() => [
    { id: "decision", titulo: "Decisión", icono: G.estado, ancho: 132, celda: (f) => <Estado lectura={decision(f)} />, ordenar: (a, b) => RANGO[a.estado] - RANGO[b.estado] },
    { id: "correo_decision", titulo: "Correo de decisión", icono: G.enviar, ancho: 200, celda: (f) => <Estado lectura={correoDecision(f)} />, ordenar: (a, b) => a.admision.localeCompare(b.admision) },
    { id: "asistencia", titulo: "Asistencia", icono: G.check, ancho: 190, celda: (f) => <Estado lectura={asistencia(f)} />, ordenar: (a, b) => a.asistencia.localeCompare(b.asistencia) },
    { id: "nivel", titulo: "Nivel", icono: G.carta, ancho: 118, celda: (f) => NIVELES[f.nivel] ?? f.nivel, ordenar: (a, b) => Object.keys(NIVELES).indexOf(a.nivel) - Object.keys(NIVELES).indexOf(b.nivel) },
    { id: "rol", titulo: "Soy", icono: G.persona, ancho: 160, celda: (f) => f.rol ? mayus(f.rol) : <span className="records-muted">—</span>, ordenar: (a, b) => a.rol.localeCompare(b.rol) },
    { id: "correo", titulo: "Correo", icono: G.correo, ancho: 230, celda: (f) => f.correo, ordenar: (a, b) => a.correo.localeCompare(b.correo) },
    { id: "linkedin", titulo: "LinkedIn", icono: G.link, ancho: 210, celda: (f) => { const u = f.linkedin && hrefLinkedin(f.linkedin); return u ? <a className="records-link" href={u} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}><span className="records-link-label">{f.linkedin.replace(/^https?:\/\/(www\.)?/, "")}</span></a> : f.linkedin || <span className="records-muted">—</span>; } },
    { id: "x", titulo: "X", icono: G.link, ancho: 130, celda: (f) => f.x ? <a className="records-link" href={`https://x.com/${encodeURIComponent(f.x)}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}><span className="records-link-label">@{f.x}</span></a> : <span className="records-muted">—</span> },
    { id: "alimentacion", titulo: "Alimentación", icono: G.texto, ancho: 160, celda: (f) => f.alimentacion || <span className="records-muted">—</span>, ordenar: (a, b) => a.alimentacion.localeCompare(b.alimentacion) },
    { id: "creado", titulo: "Se inscribió", icono: G.calendario, ancho: 140, celda: (f) => hace(f.creado), ordenar: (a, b) => a.creado.localeCompare(b.creado) },
    { id: "aviso", titulo: "Correo al inscribirse", icono: G.correo, ancho: 180, celda: (f) => <Estado lectura={confirmacion(f)} />, ordenar: (a, b) => a.aviso.localeCompare(b.aviso) },
  ], []);
  const columnasEntrada = useMemo<Columna<Fila>[]>(() => [
    { id: "llego", titulo: "Llegó", icono: G.check, ancho: 150, celda: (f) => <Llegada f={f} onMarcar={(g) => marcarRef.current(g)} />, ordenar: (a, b) => a.llego.localeCompare(b.llego) },
    { id: "asistencia", titulo: "Asistencia", icono: G.estado, ancho: 190, celda: (f) => <Estado lectura={f.origen === "puerta" ? { texto: "Agregado en la puerta", tono: "gris" } : asistencia(f)} />, ordenar: (a, b) => a.asistencia.localeCompare(b.asistencia) },
    { id: "rut", titulo: "RUT", icono: G.texto, ancho: 130, celda: (f) => f.rut || <span className="records-muted">—</span>, ordenar: (a, b) => a.rut.localeCompare(b.rut) },
    { id: "correo", titulo: "Correo", icono: G.correo, ancho: 230, celda: (f) => f.correo || <span className="records-muted">—</span>, ordenar: (a, b) => a.correo.localeCompare(b.correo) },
    { id: "alimentacion", titulo: "Alimentación", icono: G.texto, ancho: 160, celda: (f) => f.alimentacion || <span className="records-muted">—</span>, ordenar: (a, b) => a.alimentacion.localeCompare(b.alimentacion) },
  ], []);
  const enEntrada = vista === "entrada", cols = enEntrada ? columnasEntrada : columnas;
  // an order chosen in the other view falls back: by name at the door, by date elsewhere
  const ordenVista: Orden = orden.col === "_nombre" || cols.some((c) => c.id === orden.col) ? orden : enEntrada ? { col: "_nombre", dir: 1 } : { col: "creado", dir: 1 };
  const filas = useMemo(() => {
    const q = sinTildes(busca.trim());
    const base = d.filas.filter(filtro).filter((f) => !q || sinTildes(`${f.nombre} ${f.correo} ${f.rut}`).includes(q));
    return ordenVista.col === "_nombre" ? [...base].sort((a, b) => a.nombre.localeCompare(b.nombre, "es") * ordenVista.dir) : ordenarFilas(base, cols, ordenVista);
  }, [d.filas, filtro, busca, ordenVista.col, ordenVista.dir, cols]);
  const llegada = useMemo(() => {
    const dentro = d.filas.filter((f) => !f.eliminado && f.estado === "aprobado"), conf = dentro.filter((f) => f.origen !== "puerta" && f.asistencia === "confirmado");
    return { llegaron: dentro.filter((f) => f.llego).length, confirmados: conf.length, deEllos: conf.filter((f) => f.llego).length, colados: dentro.filter((f) => f.origen === "puerta").length };
  }, [d.filas]);

  // ↑ ↓ to move, enter to open, esc to close the card
  const filasRef = useRef(filas); filasRef.current = filas;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [role=dialog], [data-menu]")) return;
      const xs = filasRef.current; if (!xs.length) return;
      const i = xs.findIndex((f) => String(f.id) === foco);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const j = Math.max(0, Math.min(xs.length - 1, i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1))); setFoco(String(xs[j].id)); if (abierta != null) setAbierta(xs[j].id); }
      else if (e.key === "Enter" && foco) { e.preventDefault(); setAbierta(Number(foco)); }
      else if (e.key === "Escape" && abierta != null) { e.preventDefault(); setAbierta(null); }
    };
    window.addEventListener("keydown", tecla); return () => window.removeEventListener("keydown", tecla);
  }, [foco, abierta]);

  const ficha = abierta != null ? d.filas.find((f) => f.id === abierta) ?? null : null;
  const aprobadas = d.filas.filter((f) => !f.eliminado && f.estado === "aprobado");
  const porEnviar = { aprobado: sinCorreo(d.filas, "aprobado"), rechazado: sinCorreo(d.filas, "rechazado") };
  const enLote = lote ? porEnviar[lote] : [];

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <Barra d={d} />
      <div className="flex min-h-0 flex-1 gap-2 px-2 pb-2">
        <section className="ventana flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" aria-label="Inscripciones">
          <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 pl-4 pr-2">
            <h1 className="text-[14px] font-medium text-ink">Inscripciones</h1>
            <p className="min-w-0 text-[12.5px] text-ink-3">
              {enEntrada
                ? <>{llegada.llegaron} {llegada.llegaron === 1 ? "llegó" : "llegaron"} · {llegada.deEllos} de {llegada.confirmados} confirmados · {llegada.colados} {llegada.colados === 1 ? "agregado" : "agregados"} en la puerta</>
                : <>{aprobadas.length} de {d.puestos} puestos aprobados · {aprobadas.filter((f) => f.asistencia === "confirmado").length} confirmaron · {cuenta.revisar} por revisar</>}
            </p>
            <div className="ml-auto flex items-center gap-1 max-sm:w-full max-sm:flex-wrap">
              <button type="button" className={boton} onClick={() => setAgregando(true)} title="Alguien que llegó sin inscribirse"><Icono size={14}>{G.persona}</Icono>Agregar persona</button>
              {porEnviar.aprobado.length > 0 && <button type="button" className={boton} disabled={!d.correos} onClick={() => setLote("aprobado")}><Icono size={14}>{G.enviar}</Icono>Enviar aprobados <span className="text-ink-3">{porEnviar.aprobado.length}</span></button>}
              {porEnviar.rechazado.length > 0 && <button type="button" className={boton} disabled={!d.correos} onClick={() => setLote("rechazado")}><Icono size={14}>{G.enviar}</Icono>Enviar no quedó <span className="text-ink-3">{porEnviar.rechazado.length}</span></button>}
              <label className="ml-1 flex h-8 w-[220px] items-center max-sm:order-last max-sm:ml-0 max-sm:w-full gap-2 rounded-[8px] bg-hover px-2.5 text-ink-3 focus-within:bg-surface focus-within:shadow-[0_0_0_1.5px_var(--accent)]">
                <Icono size={14}>{G.buscar}</Icono>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setBusca(""); (e.target as HTMLElement).blur(); } }} placeholder={enEntrada ? "Buscar nombre, correo o RUT" : "Buscar nombre o correo"} aria-label="Buscar por nombre, correo o RUT" className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3" />
              </label>
            </div>
          </header>
          <div className="flex min-h-0 flex-1">
            <Tabla
              key={enEntrada ? "entrada" : "todas"}
              filas={filas}
              idDe={(f) => String(f.id)}
              nombreDe={(f) => f.nombre}
              marcaDe={(f) => String(f.id)}
              tituloPrimera="Persona"
              ordenPrimera={(a, b) => a.nombre.localeCompare(b.nombre, "es")}
              columnas={cols}
              orden={ordenVista}
              onOrden={setOrden}
              foco={foco}
              onEnfocar={setFoco}
              onAbrir={(id) => { setFoco(id); setAbierta(Number(id)); }}
              vacio={busca ? "Nadie calza con esa búsqueda." : vista === "eliminados" ? "No hay registros eliminados." : enEntrada ? "Todavía no hay nadie aprobado." : "Todavía no hay nadie aquí."}
              etiqueta="Tabla de inscripciones"
            />
          </div>
          <nav className="vistas" aria-label="Vistas">
            {VISTAS.map((v) => (
              <button key={v.id} type="button" className={`vista ${vista === v.id ? "is-active" : ""}`} aria-pressed={vista === v.id} onClick={() => setVista(v.id)}>
                {v.titulo}<span className="n">{cuenta[v.id]}</span>
              </button>
            ))}
          </nav>
        </section>

        {ficha && (
          <section className="ventana fixed inset-2 z-40 flex min-h-0 flex-col overflow-hidden min-[960px]:static min-[960px]:w-[440px] min-[960px]:shrink-0" aria-label={`Ficha de ${ficha.nombre}`} style={{ animation: "fade-in 160ms both" }}>
            <Ficha f={ficha} onCerrar={() => setAbierta(null)} hacer={hacer} ocupado={ocupado} correos={d.correos} avisar={avisar} />
          </section>
        )}
      </div>

      {agregando && <Agregar onCerrar={cerrarAgregar} onListo={agregado} />}

      {lote && (
        <Dialogo
          titulo={lote === "aprobado" ? "Enviar el correo de aprobado" : "Enviar el correo de no quedó"}
          accion={`Enviar a ${enLote.length} ${enLote.length === 1 ? "persona" : "personas"}`}
          ocupado={ocupado || !enLote.length}
          onCerrar={() => setLote(null)}
          onAceptar={() => { const ids = enLote.map((f) => f.id), q = lote; setLote(null); hacer(q === "aprobado" ? "enviar-aprobados" : "enviar-rechazados", ids); }}
        >
          <p>Le llega a {enLote.length === 1 ? "esta persona" : `estas ${enLote.length} personas, una vez a cada una`}{lote === "aprobado" ? <>, con el aviso del <span className="whitespace-nowrap">buy-in</span> y el plazo para confirmar</> : ""}:</p>
          <ul className="mt-3 flex flex-col gap-1">{enLote.map((f) => <li key={f.id} className="flex gap-2"><span className="text-ink">{f.nombre}</span><span className="truncate text-ink-3">{f.correo}</span></li>)}</ul>
        </Dialogo>
      )}
    </div>
  );
}

// La casilla de la entrada: marca o desmarca sin abrir la ficha, con la hora en que llegó.
const hora = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" });
function Llegada({ f, onMarcar }: { f: Fila; onMarcar: (f: Fila) => void }) {
  const h = f.llego ? hora.format(new Date(f.llego)) : "";
  return (
    <button type="button" role="checkbox" aria-checked={!!f.llego} aria-label={f.llego ? `${f.nombre} llegó a las ${h}. Desmarcar` : `Marcar que ${f.nombre} llegó`}
      title={f.llego ? `Marcado por ${f.llego_por || "alguien"}. Clic para desmarcar` : undefined}
      className="-ml-1.5 inline-flex h-7 max-w-full items-center gap-2 rounded-[8px] px-1.5 text-[13px] transition-colors hover:bg-hover-2"
      onClick={(e) => { e.stopPropagation(); onMarcar(f); }} onDoubleClick={(e) => e.stopPropagation()}>
      <span className="flex size-[18px] shrink-0 items-center justify-center rounded-[5px] text-white" style={f.llego ? { background: "var(--green)" } : { boxShadow: "inset 0 0 0 1.5px var(--line-strong)" }}>
        {f.llego && <Icono size={12}>{G.check}</Icono>}
      </span>
      <span className={f.llego ? "truncate text-ink" : "truncate text-ink-3"}>{f.llego ? `Llegó ${h}` : "Marcar"}</span>
    </button>
  );
}

// Alguien que llegó sin inscribirse: queda aprobado y como que llegó, y no le llega ningún correo.
const campo = "h-9 w-full rounded-[8px] bg-hover px-2.5 text-[13.5px] text-ink outline-none placeholder:text-ink-3 focus:bg-surface focus:shadow-[0_0_0_1.5px_var(--accent)]";
function Agregar({ onCerrar, onListo }: { onCerrar: () => void; onListo: (r: Respuesta & { id: number }) => void }) {
  const [v, setV] = useState({ nombre: "", rut: "", correo: "" });
  const [error, setError] = useState(""), [ocupado, setOcupado] = useState(false);
  const nombre = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = requestAnimationFrame(() => nombre.current?.focus()); return () => cancelAnimationFrame(t); }, []);   // after the dialog focuses its button
  const enviar = async () => {
    if (ocupado) return;
    if (v.nombre.trim().length < 2) { setError("Falta el nombre."); nombre.current?.focus(); return; }
    setOcupado(true); setError("");
    try { onListo(await agregarApi(v)); } catch (e) { setError((e as Error).message); setOcupado(false); }
  };
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); enviar(); } };
  const pon = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Dialogo titulo="Agregar a alguien en la puerta" accion={ocupado ? "Agregando…" : "Agregar"} ocupado={ocupado} onCerrar={onCerrar} onAceptar={enviar}>
      <div className="flex flex-col gap-3">
        <p>Queda aprobado y marcado como que llegó. No le llega ningún correo.</p>
        <label className="flex flex-col gap-1"><span className="text-[12.5px] text-ink-3">Nombre</span><input ref={nombre} value={v.nombre} onChange={pon("nombre")} onKeyDown={enter} autoComplete="off" className={campo} /></label>
        <label className="flex flex-col gap-1"><span className="text-[12.5px] text-ink-3">RUT</span><input value={v.rut} onChange={pon("rut")} onKeyDown={enter} autoComplete="off" placeholder="12.345.678-5" className={campo} /></label>
        <label className="flex flex-col gap-1"><span className="text-[12.5px] text-ink-3">Correo, si lo da</span><input type="email" value={v.correo} onChange={pon("correo")} onKeyDown={enter} autoComplete="off" className={campo} /></label>
        {error && <p className="text-[12.5px] text-red" role="alert">{error}</p>}
      </div>
    </Dialogo>
  );
}

// La barra de arriba: el evento, ver los correos, descargar el CSV, el tema y la sesión.
function Barra({ d }: { d: Datos }) {
  const [oscuro, setOscuro] = useState(() => document.documentElement.classList.contains("dark"));
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const cerrar = useCallback(() => setMenu(false), []);
  const cambiarTema = () => { const o = !oscuro; setOscuro(o); document.documentElement.classList.toggle("dark", o); localStorage.setItem("poker-tema", o ? "oscuro" : "claro"); };
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2 px-4">
      <img src="/favicon.svg" alt="" width={20} height={20} className="rounded-[5px]" />
      <span className="whitespace-nowrap text-[14px] font-semibold text-ink">Poker Night</span>
      <span className="hidden text-[13px] text-ink-3 sm:inline">inscripciones</span>
      {!d.correos && <span className="ml-2 hidden text-[12.5px] text-orange md:inline">Correos apagados en el servidor</span>}
      <div className="ml-auto flex items-center gap-0.5">
        <button ref={ref} type="button" className={boton} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} title="Ver los correos"><Icono size={14}>{G.ojo}</Icono><span className="hidden sm:inline">Ver correos</span><Icono size={12} className="text-ink-3">{G.abajo}</Icono></button>
        {menu && ref.current && (
          <MenuAnclado ancla={ref.current} onCerrar={cerrar} ancho={230} alinear="der">
            <GlideMenu className="flex flex-col gap-px">
              <FilaMenu href="/admin/correo-aprobado" onClick={cerrar}>Correo de aprobado</FilaMenu>
              <FilaMenu href="/admin/correo-rechazado" onClick={cerrar}>Correo de no quedó</FilaMenu>
            </GlideMenu>
          </MenuAnclado>
        )}
        <a href="/admin.csv" className={boton} title="Descargar CSV"><Icono size={14}>{G.descargar}</Icono><span className="hidden sm:inline">CSV</span></a>
        <button type="button" className="inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-hover-2 hover:text-ink" onClick={cambiarTema} title={oscuro ? "Tema claro" : "Tema oscuro"} aria-label={oscuro ? "Usar tema claro" : "Usar tema oscuro"}><Icono size={15}>{oscuro ? G.sol : G.luna}</Icono></button>
        <span className="ml-2 hidden text-[12.5px] text-ink-3 sm:inline">{d.yo}</span>
        <form method="post" action="/admin/logout" className="contents">
          <button type="submit" className={boton} title="Salir"><Icono size={14}>{G.salir}</Icono><span className="hidden sm:inline">Salir</span></button>
        </form>
      </div>
    </header>
  );
}
