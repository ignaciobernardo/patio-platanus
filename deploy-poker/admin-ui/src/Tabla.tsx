// Tabla genérica sobre el RecordsTable de Beautiful UI (la de amigos, que viene de psicologos):
// primera columna fija con la marca de la persona, columnas que se ordenan y se
// ensanchan, una fila en foco (↑↓) y doble clic o "Ver ficha" para abrir.
import { useEffect, useRef, useState } from "react";
import { G, Icono, colorPersona, iniciales } from "./ui";

export type Orden = { col: string; dir: 1 | -1 };

export type Columna<T> = {
  id: string;
  titulo: string;
  icono: React.ReactNode;
  ancho: number;
  celda: (f: T) => React.ReactNode;
  ordenar?: (a: T, b: T) => number;
  ayuda?: string;
  numerica?: boolean;
};

export function ordenarFilas<T>(filas: T[], columnas: Columna<T>[], orden: Orden) {
  const c = columnas.find((x) => x.id === orden.col);
  if (!c?.ordenar) return filas;
  return [...filas].sort((a, b) => c.ordenar!(a, b) * orden.dir);
}

export default function Tabla<T>({
  filas, idDe, nombreDe, marcaDe, tituloPrimera, columnas, orden, onOrden, foco, onEnfocar, onAbrir, pie, vacio, etiqueta, ordenPrimera,
}: {
  filas: T[];
  idDe: (f: T) => string;
  nombreDe: (f: T) => string;
  marcaDe?: (f: T) => string;
  tituloPrimera: string;
  ordenPrimera?: (a: T, b: T) => number;
  columnas: Columna<T>[];
  orden: Orden;
  onOrden: (o: Orden) => void;
  foco: string | null;
  onEnfocar: (id: string) => void;
  onAbrir: (id: string) => void;
  pie?: React.ReactNode;
  vacio: string;
  etiqueta: string;
}) {
  const [anchos, setAnchos] = useState<Record<string, number>>(() => Object.fromEntries([["_nombre", 210], ...columnas.map((c) => [c.id, c.ancho])]));
  const [redim, setRedim] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // lleva la fila en foco a la vista
  useEffect(() => {
    if (!foco) return;
    // solo vertical: scrollIntoView también corre la tabla de lado, porque la fila es más ancha que el panel
    requestAnimationFrame(() => {
      const s = scrollRef.current;
      const fila = s?.querySelector<HTMLElement>(`[data-fila="${CSS.escape(foco)}"]`);
      if (!s || !fila) return;
      const cab = s.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const r = fila.getBoundingClientRect(), c = s.getBoundingClientRect();
      if (r.top < c.top + cab) s.scrollTop -= c.top + cab - r.top;
      else if (r.bottom > c.bottom) s.scrollTop += r.bottom - c.bottom;
    });
  }, [foco]);

  const empezar = (id: string, min = 90) => (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX, w0 = anchos[id];
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    setRedim(id);
    const mover = (ev: PointerEvent) => setAnchos((a) => ({ ...a, [id]: Math.max(min, w0 + ev.clientX - x0) }));
    const fin = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", fin);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setRedim(null);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", fin);
  };

  const clicOrden = (col: string) => onOrden(orden.col === col ? { col, dir: orden.dir === 1 ? -1 : 1 } : { col, dir: 1 });
  const flecha = (col: string) => (
    <span className={`records-sort ${orden.col === col ? "is-visible" : ""}`} aria-hidden style={{ transform: orden.col === col && orden.dir === -1 ? "rotate(180deg)" : undefined }}>
      <Icono size={12}>{G.orden}</Icono>
    </span>
  );
  const anchoTotal = anchos._nombre + columnas.reduce((a, c) => a + anchos[c.id], 0) + 120 + 12;

  return (
    <div className="records-shell is-fill">
      <div ref={scrollRef} className="records-scroll" aria-label={etiqueta}>
        <table className="records-table" style={{ width: "100%", minWidth: anchoTotal }}>
          <colgroup>
            <col style={{ width: anchos._nombre }} />
            {columnas.map((c) => <col key={c.id} style={{ width: anchos[c.id] }} />)}
            <col style={{ width: 120 }} />
            <col style={{ width: 12 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="records-header-cell records-sticky-cell">
                <div className="records-company-header" style={{ cursor: ordenPrimera ? "pointer" : "default" }} onClick={() => ordenPrimera && clicOrden("_nombre")}>
                  <span>{tituloPrimera}</span>
                  {ordenPrimera && flecha("_nombre")}
                </div>
                <span role="separator" aria-orientation="vertical" className={`records-resize-handle ${redim === "_nombre" ? "is-resizing" : ""}`} onPointerDown={empezar("_nombre", 160)} />
              </th>
              {columnas.map((c) => (
                <th key={c.id} className="records-header-cell" title={c.ayuda}>
                  <button type="button" className="records-header-button" onClick={() => c.ordenar && clicOrden(c.id)} style={{ cursor: c.ordenar ? "pointer" : "default" }}>
                    <span className="records-header-icon"><Icono size={15}>{c.icono}</Icono></span>
                    <span className="truncate">{c.titulo}</span>
                    {c.ordenar && flecha(c.id)}
                  </button>
                  <span role="separator" aria-orientation="vertical" className={`records-resize-handle ${redim === c.id ? "is-resizing" : ""}`} onPointerDown={empezar(c.id)} />
                </th>
              ))}
              <th className="records-header-cell" />
              <th className="records-header-cell" />
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => {
              const id = idDe(f);
              const nombre = nombreDe(f);
              return (
                <tr key={id} data-fila={id} className={`records-row ${foco === id ? "is-focus" : ""}`} onClick={() => onEnfocar(id)} onDoubleClick={() => onAbrir(id)} onMouseDown={(e) => { if (e.detail > 1) e.preventDefault(); }}>
                  <td className="records-cell records-sticky-cell records-company-cell">
                    <span className="records-rownum">{i + 1}</span>
                    <span className="records-company-mark" style={{ background: colorPersona(marcaDe?.(f) ?? id), color: "white", fontSize: 9.5 }}>{iniciales(nombre)}</span>
                    <span title={nombre} className="records-company-name">{nombre}</span>
                  </td>
                  {columnas.map((c) => (
                    <td key={c.id} className="records-cell" style={c.numerica ? { fontVariantNumeric: "tabular-nums" } : undefined}>{c.celda(f)}</td>
                  ))}
                  <td className="records-cell">
                    <button type="button" className="records-link records-ficha" title="Abrir la ficha (↵)" onClick={(e) => { e.stopPropagation(); onAbrir(id); }}>
                      <span className="records-link-label">Ver ficha</span>
                      <Icono size={12}>{G.flecha}</Icono>
                    </button>
                  </td>
                  <td className="records-cell" />
                </tr>
              );
            })}
            {filas.length === 0 && (
              <tr className="records-row">
                <td className="records-cell records-sticky-cell records-muted">{vacio}</td>
                <td className="records-cell" colSpan={columnas.length + 2} />
              </tr>
            )}
          </tbody>
          {pie && (
            <tfoot>
              <tr className="records-calculation-row">
                <td className="records-cell" colSpan={columnas.length + 3}>{pie}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

/** Texto gris de celda vacía. */
export const Vacio = ({ children }: { children: React.ReactNode }) => <span className="records-muted">{children}</span>;
