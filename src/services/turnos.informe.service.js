import TurnosService from "./turnos.service.js";
import TurnosModel from "../models/turnos.model.js";
import TurnosRegistrosModel from "../models/turnos.registros.model.js";
import TurnosInformeModel from "../models/turnos.informe.model.js";
import { conOpciones, capitalizar } from "./turnos.registros.service.js";
import { MODULOS, moduloPorClave } from "../utils/turnosModulos.js";
import { permiteAlcance } from "../utils/turnosPermisos.js";
import { fechaLocalColombia } from "../utils/turnosRegistros.js";
import { alcanceDelTurno, desdeDelTurno } from "../utils/turnosAlcanceTurno.js";
import { construirInformeExcel, fechaParaExcel, datosAJson, datosDeJson } from "../utils/turnosInformeExcel.js";
import { construirInformePdf } from "../utils/turnosInformePdf.js";
import { claveEmpresa, rutaInforme, rutaPdf, guardarArchivo, leerArchivo, existeArchivo, borrarArchivo } from "../utils/turnosArchivos.js";
import Logger from "../helpers/logger.js";

const turnos = TurnosService.getInstance();
const base = TurnosModel.getInstance();
const registros = TurnosRegistrosModel.getInstance();
const informes = TurnosInformeModel.getInstance();

const errorHttp = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode }, extra);
const idONull = (v) => (v == null || v === "" || Number(v) === 0 ? null : Number(v));
const nombreDe = (u) => [u.pnombre, u.snombre, u.papellido, u.sapellido].filter(Boolean).join(" ").trim() || u.usuario;
const MAX_MARCAS = 500;
const NOTA_PENDIENTE = "Pendiente de recibir";
const SUFIJO_COPIA = ".datos.json";

/** Formato pedido para descargar un informe: "xlsx" (por defecto) o "pdf". */
const formatoDe = (v) => {
  if (v === undefined || v === null || v === "" || v === "xlsx") return "xlsx";
  if (v === "pdf") return "pdf";
  throw errorHttp(400, "Formato de informe no válido.");
};

/** El PDF que acompaña a un Excel guardado. Si no se puede generar, el informe sigue: queda solo en Excel. */
const pdfDeRespaldo = async (contenido) => {
  try {
    return await construirInformePdf(contenido);
  } catch (err) {
    Logger.error(`[turnos.informe] no se pudo generar el PDF: ${err.message}`);
    return null;
  }
};

/** Guarda el PDF junto al Excel; sin PDF quita el que hubiera en esa ruta, para no ofrecer uno que ya no corresponde. */
const guardarPdf = async (relativaXlsx, pdf) => {
  try {
    if (pdf) await guardarArchivo(rutaPdf(relativaXlsx), pdf);
    else await borrarArchivo(rutaPdf(relativaXlsx));
  } catch (err) {
    Logger.error(`[turnos.informe] no se pudo guardar el PDF: ${err.message}`);
  }
};

/** "2026-11-20T15:30:00" -> "20/11/2026 15:30". */
const fechaLegible = (local) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : local;
};

/** Valor de una celda del informe a partir de la fila de la base y la definición del campo. */
const celda = (m, clave, fila) => {
  if (clave === "estado") return m.estados[fila.estado] ?? "";
  const c = m.campos.find((x) => x.clave === clave);
  const v = fila[clave];
  if (v === null || v === undefined || v === "") return "";
  switch (c.tipo) {
    case "fechahora": return fechaParaExcel(v) ?? "";
    case "catalogo": return String(fila[`${clave}__nombre`] ?? v);
    case "seleccion": {
      const lista = c.dependeDe ? c.opcionesPorValor?.[String(fila[c.dependeDe] ?? "")] ?? [] : c.opciones ?? [];
      return lista.find((o) => String(o.valor) === String(v))?.etiqueta ?? String(v);
    }
    case "entero":
    case "numero": {
      const n = Number(v);
      return Number.isFinite(n) ? n : String(v);
    }
    default: return String(v);
  }
};

/**
 * Informe diario de operación: las tareas pendientes de la zona que están a cargo de quien lo genera y marcadas «A informe diario».
 * Con el permiso «Reportar y transferir todo lo del turno» también las que creó otra persona y nadie tiene a cargo; con «Dejar constancia
 * de lo finalizado» suma las tareas finalizadas desde el inicio del turno, que salen con fondo verde claro solo como trazabilidad.
 * Se descarga cuando se quiere, y se genera y guarda automáticamente al transferir el turno (roles que deciden sobre el informe).
 */
export default class TurnosInformeService {
  static instance;
  static getInstance() {
    if (!TurnosInformeService.instance) TurnosInformeService.instance = new TurnosInformeService();
    return TurnosInformeService.instance;
  }

  /**
   * Genera el informe. opciones: { zona_id, receptores: [cod] (quienes reciben el turno; vacío = sin indicar), almacenar,
   *   todas (lo del turno aunque no lo haya creado), constancia (suma las finalizadas), desde (inicio del turno, ISO),
   *   formato ("xlsx" o "pdf", solo para descargar), conPdf (devolver además el PDF, para guardarlo con el Excel) }.
   * Devuelve { buffer, nombre, id (si se guardó), pdf (si se pidió conPdf o se guardó) }. Guardar siempre guarda el Excel.
   */
  generar = async (session, usuarioCod, opciones = {}, ahora = new Date()) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    this.#exigir(ctx, "informe.generar");
    const formato = formatoDe(opciones.formato);
    const zonaId = idONull(opciones.zona_id);
    if (!permiteAlcance(ctx.alcance, zonaId, null)) throw errorHttp(403, "No puedes ver registros de esa zona.");
    const yo = Number(ctx.usuario.usuario_cod);
    const fechaLocal = fechaLocalColombia(ahora);

    const turno = alcanceDelTurno(ctx.usuario, opciones, ahora);
    const { secciones, constancias } = await this.#secciones(session, zonaId, yo, turno);
    const receptores = [...new Set((opciones.receptores ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    const personas = await informes.personas(session, [yo, ...receptores]);
    const entrega = personas.find((p) => Number(p.cod) === yo);
    const quienesRecibe = receptores.map((c) => personas.find((p) => Number(p.cod) === c)).filter(Boolean);

    const zona = ctx.alcance.zonas.find((z) => z.id === zonaId);
    const datos = {
      titulo: "INFORME DIARIO DE OPERACIÓN",
      meta: `Zona: ${zona?.nombre ?? "Sin asignar"} · Generado: ${fechaLegible(fechaLocal)} · Entrega: ${entrega ? nombreDe(entrega) : "—"}`,
      secciones,
      constancias,
    };
    // Quien recibe firma al CONFIRMAR la recepción (ver actualizarRecepcion): al generar el informe cada persona sale "pendiente de recibir".
    const recibe = quienesRecibe.length
      ? quienesRecibe.map((p) => ({ nombre: nombreDe(p), firma: null, nota: NOTA_PENDIENTE }))
      : [{ nombre: "", firma: null }];
    // Excel y PDF se dibujan con este mismo contenido.
    const contenido = {
      ...datos,
      entrega: { nombre: entrega ? nombreDe(entrega) : "", firma: entrega ? await leerArchivo(entrega.firma_imagen) : null },
      recibe,
    };

    const { nombre } = rutaInforme({ session, usuarioCod: yo, fechaLocal });
    // Copia de lo dibujado (sin firmas) para rehacer el informe cuando alguien confirme la recepción.
    const copia = { datos, entregaCod: yo };
    if (formato === "pdf" && !opciones.almacenar) return { buffer: await construirInformePdf(contenido), nombre: rutaPdf(nombre), id: null, copia };
    const buffer = await construirInformeExcel(contenido);
    const pdf = opciones.conPdf || opciones.almacenar ? await pdfDeRespaldo(contenido) : null;
    const id = opciones.almacenar ? (await this.guardar(session, yo, buffer, ahora, copia, pdf)).id : null;
    return { buffer, nombre, id, copia, pdf };
  };

  /** Guarda un informe ya generado en la carpeta de la empresa y lo registra en el histórico de quien lo generó. */
  guardar = async (session, usuarioCod, buffer, ahora = new Date(), copia = null, pdf = null) => {
    const yo = Number(usuarioCod);
    const { nombre, relativa } = rutaInforme({ session, usuarioCod: yo, fechaLocal: fechaLocalColombia(ahora) });
    await guardarArchivo(relativa, buffer);
    if (copia) await guardarArchivo(`${relativa}${SUFIJO_COPIA}`, Buffer.from(datosAJson(copia), "utf8"));
    await guardarPdf(relativa, pdf);
    const fila = await informes.insertarInforme(session, yo, relativa);
    return { id: Number(fila.id), nombre };
  };

  /**
   * Marca o desmarca tareas para el informe diario. body: { marcas: [{ modulo, id, incluir }], desde? }.
   * Solo sobre tareas a tu cargo (y, con «Reportar y transferir todo lo del turno», las abiertas que otra persona creó desde `desde`, el inicio del turno);
   * si alguna ya no lo está se avisa y no se cambia ninguna.
   */
  marcar = async (session, usuarioCod, body = {}) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    this.#exigir(ctx, "informe.generar");
    const yo = Number(ctx.usuario.usuario_cod);
    const permisos = ctx.usuario.permisos;
    const opcionesMarca = { ajenas: permisos.has("turno.reportar_todo"), desde: desdeDelTurno(body.desde) };
    const lista = body.marcas;
    if (!Array.isArray(lista) || lista.length === 0) throw errorHttp(400, "No hay cambios para guardar.");
    if (lista.length > MAX_MARCAS) throw errorHttp(400, `Puedes cambiar hasta ${MAX_MARCAS} tareas a la vez.`);

    const vistas = new Set();
    const cambios = lista.map((x) => {
      const m = moduloPorClave(String(x?.modulo ?? ""));
      const id = Number(x?.id);
      if (!m || !Number.isInteger(id) || id <= 0 || typeof x.incluir !== "boolean") throw errorHttp(400, "Una de las tareas indicadas no es válida.");
      const k = `${m.clave}:${id}`;
      if (vistas.has(k)) throw errorHttp(400, "Una tarea está repetida en la lista.");
      vistas.add(k);
      return { m, id, incluir: x.incluir };
    });

    const resultado = await base.transaccion(session, async (con) => {
      let n = 0;
      for (const c of cambios) {
        if (!(await informes.marcarInforme(con, c.m, c.incluir, yo, c.id, opcionesMarca))) throw errorHttp(409, "Una tarea ya no está a tu cargo. Actualiza la lista e inténtalo de nuevo.");
        n++;
      }
      await base.insertAuditoria(con, {
        usuarioCod: yo, rolId: ctx.usuario.rol_id, accion: "informe_marcas", modulo: null, registroId: null,
        detalle: { incluidas: cambios.filter((c) => c.incluir).length, excluidas: cambios.filter((c) => !c.incluir).length },
      });
      return n;
    });
    return { actualizadas: resultado };
  };

  /** Informes guardados de quien consulta (los generó al transferir el turno), del más reciente al más antiguo. */
  historico = async (session, usuarioCod) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    this.#exigir(ctx, "informe.historico");
    const filas = await informes.listarInformes(session, Number(ctx.usuario.usuario_cod));
    // Los informes anteriores a la versión PDF solo tienen Excel: se ofrece PDF únicamente donde el archivo existe.
    return {
      informes: await Promise.all(
        filas.map(async (f) => ({ id: Number(f.id), fecha: f.fecha, nombre: f.ruta.split("/").pop(), tiene_pdf: await existeArchivo(rutaPdf(f.ruta)) })),
      ),
    };
  };

  /** Contenido de un informe guardado propio, en Excel o PDF. */
  abrir = async (session, usuarioCod, id, formatoPedido) => {
    const ctx = await turnos.baseDeUsuario(session, usuarioCod);
    this.#exigir(ctx, "informe.historico");
    const formato = formatoDe(formatoPedido);
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) throw errorHttp(400, "Identificador no válido.");
    const fila = await informes.informePorId(session, n);
    if (!fila || Number(fila.usuario_cod) !== Number(ctx.usuario.usuario_cod)) throw errorHttp(404, "El informe no existe.");
    // La ruta guardada debe pertenecer a la carpeta de esta empresa.
    if (!String(fila.ruta).startsWith(`${claveEmpresa(session)}/`)) throw errorHttp(404, "El informe no existe.");
    const ruta = formato === "pdf" ? rutaPdf(fila.ruta) : fila.ruta;
    const buffer = await leerArchivo(ruta);
    if (!buffer) throw errorHttp(404, formato === "pdf" ? "Este informe no tiene versión en PDF." : "El archivo del informe ya no está disponible.");
    return { buffer, nombre: ruta.split("/").pop() };
  };

  /**
   * Rehace el informe de una transferencia con el estado actual de quienes reciben: a cada persona que ya confirmó se le pone su firma
   * (si tiene guardada una en su perfil), la fecha y la hora; las demás siguen "pendiente de recibir". Sobrescribe el Excel y el PDF.
   * Devuelve false si el informe no se puede rehacer (es anterior a este cambio y no guardó su copia, o ya no está el archivo).
   * De a uno por informe: con dos confirmaciones simultáneas, quien escribe de último ya ve las dos firmas.
   */
  actualizarRecepcion = async (session, informeId) =>
    base.transaccion(session, async (con) => {
      await informes.bloquearInforme(con, Number(informeId));
      return this.#rehacerConRecepciones(session, con, informeId);
    });

  /** `con` es la conexión que tiene el turno: todo se lee con ella para no pedir otra al grupo mientras los demás esperan. */
  #rehacerConRecepciones = async (session, con, informeId) => {
    const fila = await informes.informePorId(con, Number(informeId));
    if (!fila || !String(fila.ruta).startsWith(`${claveEmpresa(session)}/`)) return false;
    const crudo = await leerArchivo(`${fila.ruta}${SUFIJO_COPIA}`);
    if (!crudo) return false;
    const { datos, entregaCod } = datosDeJson(crudo.toString("utf8"));
    const receptores = await informes.receptoresDeInforme(con, Number(informeId));
    if (receptores.length === 0) return false;
    const [entrega] = await informes.personas(con, [Number(entregaCod)]);
    const recibe = [];
    for (const r of receptores) {
      if (!r.recibida) {
        recibe.push({ nombre: nombreDe(r), firma: null, nota: NOTA_PENDIENTE });
        continue;
      }
      const firma = await leerArchivo(r.firma_imagen);
      recibe.push({ nombre: nombreDe(r), firma, nota: `Recibido el ${fechaLegible(r.recibida)}${firma ? "" : " · sin firma registrada"}` });
    }
    const contenido = {
      ...datos,
      entrega: { nombre: entrega ? nombreDe(entrega) : "", firma: entrega ? await leerArchivo(entrega.firma_imagen) : null },
      recibe,
    };
    await guardarArchivo(fila.ruta, await construirInformeExcel(contenido));
    await guardarPdf(fila.ruta, await pdfDeRespaldo(contenido));
    return true;
  };

  /** Contenido de un informe guardado, sin revisar de quién es: quien llama ya comprobó que puede verlo (por ejemplo, es parte de la entrega). */
  abrirPorId = async (session, informeId) => {
    const fila = await informes.informePorId(session, Number(informeId));
    if (!fila || !String(fila.ruta).startsWith(`${claveEmpresa(session)}/`)) throw errorHttp(404, "El informe no existe.");
    const buffer = await leerArchivo(fila.ruta);
    if (!buffer) throw errorHttp(404, "El archivo del informe ya no está disponible.");
    return { buffer, nombre: fila.ruta.split("/").pop() };
  };

  // ── internos ──────────────────────────────────────────────────────────────────────────────────────────────────────
  #exigir = ({ usuario }, permiso) => {
    if (!usuario.permisos.has(permiso)) throw errorHttp(403, "No tienes permiso para esta acción.");
  };

  /** Bloques del informe en el orden del original, con una tabla por región o sección donde corresponde. */
  #secciones = async (session, zonaId, yo, turno = {}) => {
    let constancias = 0;
    const definiciones = Object.values(MODULOS).filter((m) => m.informe).sort((a, b) => a.informe.orden - b.informe.orden); // solo los que salen en el informe
    const salida = [];
    for (const def of definiciones) {
      const m = await conOpciones(session, def);
      const pendientes = await registros.misTareas(session, m, zonaId, yo, { soloInforme: true, ascendente: true, delTurno: turno.todas === true, desde: turno.desde });
      const resueltas = turno.constancia ? await registros.resueltasDelTurno(session, m, zonaId, { desde: turno.desde, visiblePara: turno.visiblePara ?? null }) : [];
      constancias += resueltas.length;
      const filas = [...pendientes, ...resueltas.map((f) => ({ ...f, __constancia: true }))];
      const cabecera = (clave) => m.informe.cabeceras?.[clave] ?? (clave === "estado" ? "Estado" : m.campos.find((c) => c.clave === clave).etiqueta);
      const cabeceras = m.informe.columnas.map(cabecera);
      const aFilas = (lista) =>
        lista.map((f) => {
          const valores = m.informe.columnas.map((c) => celda(m, c, f));
          return f.__constancia ? { valores, constancia: true } : valores;
        });

      let tablas;
      const agrupar = m.informe.agruparPor;
      if (!agrupar) tablas = [{ cabeceras, filas: aFilas(filas) }];
      else {
        const grupos = agrupar.fuente === "regiones"
          ? (await registros.catalogo(session, "ciudad_evento")).map((r) => ({ valor: r.id, nombre: String(r.nombre).toUpperCase() }))
          : (await registros.secciones(session)).map((s) => ({ valor: capitalizar(s.nombre), nombre: String(s.nombre).toUpperCase() }));
        tablas = grupos.map((g) => ({
          titulo: agrupar.titulo ? `${agrupar.titulo} ${g.nombre}` : g.nombre,
          cabeceras,
          filas: aFilas(filas.filter((f) => f[agrupar.campo] === g.valor)),
        }));
        // Lo que no cae en ningún grupo (región o sección que ya no existe) no se pierde: va en una tabla aparte.
        const sueltas = filas.filter((f) => !grupos.some((g) => g.valor === f[agrupar.campo]));
        if (sueltas.length) tablas.push({ titulo: "OTROS", cabeceras, filas: aFilas(sueltas) });
      }
      salida.push({ bloque: m.informe.bloque, subtitulo: m.informe.subtitulo, tablas });
    }
    return { secciones: salida, constancias };
  };
}
