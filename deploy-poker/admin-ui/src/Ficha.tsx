// La ficha de una inscripción: arriba lo que hay que decidir (aprobar, no quedó, mandar el correo, pedir que confirme),
// después lo que escribió en la hoja, cómo va su admisión y su asistencia, y abajo eliminar o restaurar.
import { useState } from "react";
import type { Accion, Fila } from "./api";
import {
  Dato, Dialogo, Estado, G, Icono, Marca, NIVELES, Seccion, asistencia, boton, botonFuerte, botonPeligro, confirmacion, correoDecision, decision,
  fechaHora, hace, hrefLinkedin, mayus, primerNombre,
} from "./ui";

export default function Ficha({ f, onCerrar, hacer, ocupado, correos, avisar }: {
  f: Fila; onCerrar: () => void; hacer: (a: Accion, ids: number[]) => void; ocupado: boolean; correos: boolean; avisar: (t: string, error?: boolean) => void;
}) {
  const [borrar, setBorrar] = useState(false);
  const dec = decision(f), mail = correoDecision(f), asis = asistencia(f), nombreCorto = primerNombre(f.nombre);
  const quien = f.estado === "aprobado" ? "aprobado" : "rechazado";
  const ver = f.estado ? `/admin/correo-${quien}?id=${f.id}` : null;
  const li = f.linkedin ? hrefLinkedin(f.linkedin) : null;
  const copiar = (t: string) => navigator.clipboard.writeText(t).then(() => avisar("Copiado"), () => avisar("No se pudo copiar", true));

  // lo que toca hacer ahora, según en qué paso va
  let acciones: React.ReactNode = null;
  if (f.eliminado) acciones = null;
  else if (!f.estado) acciones = (<>
    <button type="button" className={botonFuerte} disabled={ocupado} onClick={() => hacer("aprobar", [f.id])}><Icono size={14}>{G.check}</Icono>Aprobar</button>
    <button type="button" className={boton} disabled={ocupado} onClick={() => hacer("rechazar", [f.id])}>No quedó</button>
  </>);
  else if (f.admision === "" || f.admision === "error") acciones = (<>
    <button type="button" className={botonFuerte} disabled={ocupado || !correos} title={correos ? undefined : "Los correos están apagados en el servidor"} onClick={() => hacer(f.estado === "aprobado" ? "enviar-aprobado" : "enviar-rechazado", [f.id])}>
      <Icono size={14}>{G.enviar}</Icono>{f.admision === "error" ? "Reintentar el correo" : f.estado === "aprobado" ? "Enviar correo de aprobado" : "Enviar correo de no quedó"}
    </button>
    <button type="button" className={boton} disabled={ocupado} onClick={() => hacer("desaprobar", [f.id])}><Icono size={14}>{G.volver}</Icono>{f.estado === "aprobado" ? "Quitar aprobación" : "Deshacer"}</button>
  </>);
  else if (f.estado === "aprobado" && f.admision === "enviado" && (f.asistencia === "vencido" || !f.enlace)) acciones = (
    <button type="button" className={botonFuerte} disabled={ocupado || !correos} onClick={() => hacer("pedir-confirmacion", [f.id])}><Icono size={14}>{G.reloj}</Icono>{f.enlace ? "Pedir confirmación otra vez" : "Pedir confirmación"}</button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <Marca nombre={f.nombre} semilla={String(f.id)} size={22} />
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{f.nombre}</h2>
        <button type="button" onClick={onCerrar} title="Cerrar (esc)" aria-label="Cerrar la ficha" className="flex size-7 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink"><Icono size={15}>{G.cerrar}</Icono></button>
      </header>

      <div className="scroll-fino flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-5 pt-5 pb-10">
        <div className="flex flex-col gap-1">
          <p className="text-[20px] font-medium tracking-[-0.01em] text-ink">{f.nombre}</p>
          <p className="text-[13px] text-ink-3">{f.origen === "puerta" ? `${[f.rut, f.correo].filter(Boolean).join(" · ")}${f.rut || f.correo ? " · " : ""}agregado en la puerta ${hace(f.creado)}` : `${f.correo} · se inscribió ${hace(f.creado)}`}</p>
        </div>

        {f.eliminado ? (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] text-ink-2">Se eliminó el {fechaHora(f.eliminado)}{f.eliminado_por ? ` (${f.eliminado_por})` : ""}. No aparece en la lista ni en los envíos.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={botonFuerte} disabled={ocupado} onClick={() => hacer("restaurar", [f.id])}><Icono size={14}>{G.volver}</Icono>Restaurar</button>
              <button type="button" className={botonPeligro} disabled={ocupado} onClick={() => setBorrar(true)}><Icono size={14}>{G.basura}</Icono>Borrar para siempre</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-ink">
              <Estado lectura={dec} />
              {mail && <Estado lectura={{ ...mail, texto: `Correo: ${mail.texto.toLowerCase()}` }} conDetalle={mail.texto !== "Error"} />}
              {asis && <Estado lectura={asis} conDetalle />}
            </div>
            {f.admision === "error" && f.admision_detalle && <p className="text-[12.5px] text-red">{f.admision_detalle}</p>}
            {f.admision === "pendiente" && <p className="text-[12.5px] text-ink-3">El correo está saliendo; si Mailgun pide esperar, se reintenta solo.</p>}
            {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
            {f.estado === "aprobado" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button type="button" className={boton + " -ml-3"} disabled={ocupado} onClick={() => hacer(f.llego ? "no-llego" : "llego", [f.id])}><Icono size={14}>{f.llego ? G.volver : G.check}</Icono>{f.llego ? "Desmarcar llegada" : "Marcar que llegó"}</button>
                {f.llego && <span className="text-[12.5px] text-ink-3">Llegó el {fechaHora(f.llego)}{f.llego_por ? ` · ${f.llego_por}` : ""}</span>}
              </div>
            )}
            {f.estado === "aprobado" && f.admision === "enviado" && f.asistencia === "" && f.confirmar_hasta && (
              <p className="text-[12.5px] text-ink-3">{nombreCorto} tiene hasta el {fechaHora(f.confirmar_hasta)} para confirmar. Le llegan recordatorios 6 h y 1 h antes.</p>
            )}
            {!correos && f.estado && f.admision !== "enviado" && <p className="text-[12.5px] text-orange">Los correos están apagados en el servidor: no se puede enviar.</p>}
          </div>
        )}

        <Seccion titulo="Lo que escribió en la hoja">
          <div className="flex flex-col">
            <Dato etiqueta="Correo">
              <span className="truncate">{f.correo}</span>
              <button type="button" title="Copiar" onClick={() => copiar(f.correo)} className="ml-1 flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink"><Icono size={14}>{G.copiar}</Icono></button>
            </Dato>
            {f.rut && <Dato etiqueta="RUT">{f.rut}</Dato>}
            <Dato etiqueta="Nivel de poker">{NIVELES[f.nivel] ?? f.nivel}</Dato>
            <Dato etiqueta="Soy">{f.rol ? mayus(f.rol) : <span className="text-ink-3">Nada marcado</span>}</Dato>
            <Dato etiqueta="LinkedIn">{f.linkedin ? li ? <a className="truncate text-accent hover:underline" href={li} target="_blank" rel="noopener noreferrer">{f.linkedin}</a> : <span className="truncate">{f.linkedin}</span> : <span className="text-ink-3">—</span>}</Dato>
            <Dato etiqueta="X">{f.x ? <a className="truncate text-accent hover:underline" href={`https://x.com/${encodeURIComponent(f.x)}`} target="_blank" rel="noopener noreferrer">@{f.x}</a> : <span className="text-ink-3">—</span>}</Dato>
            <Dato etiqueta="Alimentación">{f.alimentacion || <span className="text-ink-3">—</span>}</Dato>
          </div>
        </Seccion>

        <Seccion titulo="Cómo va">
          <ol className="flex flex-col gap-2.5 text-[13px]">
            <Paso hecho texto="Se inscribió" detalle={fechaHora(f.creado)} />
            <Paso hecho={!!f.estado} texto={f.estado === "rechazado" ? "No quedó" : "Aprobado"} detalle={f.estado ? `${fechaHora(f.estado_fecha)}${f.estado_por ? ` · ${f.estado_por}` : ""}` : "por decidir"} malo={f.estado === "rechazado"} />
            <Paso hecho={f.admision === "enviado"} texto={f.estado === "rechazado" ? "Correo de no quedó" : "Correo de aprobado"} detalle={mail ? `${mail.texto}${mail.detalle && mail.texto !== "Error" ? ` · ${mail.detalle}` : ""}` : "después de decidir"} malo={f.admision === "error"} />
            {f.estado !== "rechazado" && <Paso hecho={f.asistencia === "confirmado"} texto="Confirma que va" detalle={asis ? `${asis.texto}${asis.detalle ? ` · ${asis.detalle}` : ""}` : "con el correo de aprobado"} malo={f.asistencia === "no_va" || f.asistencia === "vencido"} />}
          </ol>
          {ver && <a href={ver} target="_blank" rel="noopener" className={`${boton} -ml-3 self-start`}><Icono size={14}>{G.ojo}</Icono>Ver su correo de {f.estado === "aprobado" ? "aprobado" : "no quedó"}</a>}
        </Seccion>

        <Seccion titulo="Correo al inscribirse">
          <Dato etiqueta="Confirmación"><Estado lectura={confirmacion(f)} conDetalle /></Dato>
        </Seccion>

        {!f.eliminado && (
          <div className="flex pt-2">
            <button type="button" className={botonPeligro + " -ml-3"} disabled={ocupado || f.admision === "pendiente"} title={f.admision === "pendiente" ? "Espera a que salga su correo" : "Sale de la lista; se puede restaurar"} onClick={() => hacer("eliminar", [f.id])}><Icono size={14}>{G.basura}</Icono>Eliminar</button>
          </div>
        )}
      </div>

      {borrar && (
        <Dialogo titulo={`Borrar para siempre el registro de ${f.nombre}`} accion="Borrar para siempre" peligro ocupado={ocupado} onCerrar={() => setBorrar(false)} onAceptar={() => { setBorrar(false); hacer("borrar", [f.id]); }}>
          Se borra todo lo que escribió en la hoja ({f.correo}). No se puede deshacer.
        </Dialogo>
      )}
    </div>
  );
}

function Paso({ hecho, texto, detalle, malo }: { hecho: boolean; texto: string; detalle: string; malo?: boolean }) {
  return (
    <li className="grid grid-cols-[16px_minmax(0,1fr)] items-start gap-2.5">
      <span className="mt-[5px] flex size-[11px] items-center justify-center rounded-full" style={{ background: malo ? "var(--red)" : hecho ? "var(--green)" : "transparent", boxShadow: hecho || malo ? undefined : "inset 0 0 0 1.5px var(--line-strong)" }} />
      <span className="min-w-0"><span className={hecho || malo ? "text-ink" : "text-ink-3"}>{texto}</span><span className="block truncate text-[12.5px] text-ink-3">{detalle}</span></span>
    </li>
  );
}
