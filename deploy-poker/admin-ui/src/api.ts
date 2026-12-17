// What the admin reads from the sign-up service (api/server.mjs, /admin/api) and the one call that changes anything.
export type Fila = {
  id: number; creado: string; nombre: string; correo: string; linkedin: string; x: string; nivel: string; rol: string; alimentacion: string;
  aviso: string; aviso_detalle: string;                                   // the email on signing up: '' pendiente · enviado · error · repetido · anterior
  estado: "" | "aprobado" | "rechazado"; estado_fecha: string; estado_por: string;
  admision: "" | "pendiente" | "enviado" | "error" | "puerta"; admision_fecha: string; admision_detalle: string;   // the decision's email
  eliminado: string; eliminado_por: string;
  asistencia: "" | "confirmado" | "no_va" | "vencido"; asistencia_fecha: string; confirmar_hasta: string; recordatorios: number; enlace: boolean;
  rut: string; llego: string; llego_por: string; origen: "" | "puerta";   // the door: when they arrived and who marked it; "puerta" = added there
};
export type Datos = { yo: string; filas: Fila[]; puestos: number; correos: boolean };
export type Accion = "aprobar" | "rechazar" | "desaprobar" | "enviar-aprobado" | "enviar-rechazado" | "enviar-aprobados" | "enviar-rechazados" | "eliminar" | "restaurar" | "borrar" | "pedir-confirmacion" | "llego" | "no-llego";
export type Respuesta = { aviso: { texto: string; mal?: boolean } | null; datos: Datos };

async function pide<T>(metodo: "GET" | "POST", ruta: string, cuerpo?: unknown): Promise<T> {
  const r = await fetch("/admin/api/" + ruta, { method: metodo, credentials: "same-origin", headers: cuerpo ? { "content-type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  if (r.status === 401) { location.href = "/admin/login"; throw new Error("Tu sesión terminó."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j as T;
}
export const leer = () => pide<Datos>("GET", "datos");
export const hacer = (accion: Accion, ids: number[]) => pide<Respuesta>("POST", "accion", { accion, ids });
export const agregar = (b: { nombre: string; rut: string; correo: string }) => pide<Respuesta & { id: number }>("POST", "agregar", b);
