// Lógica pura del reentrenamiento automático GMR (testeable sin BD ni ML).

export const VENTANA_MIN = 60; // minutos tras la hora configurada en que aún se intenta el run del día
export const ESTADOS_FINALES = new Set(["completado", "error"]);

export const horaAMinutos = (hora) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hora ?? "").trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h > 23 || mi > 59 ? null : h * 60 + mi;
};

// Fecha/hora actual en America/Bogota -> { dia: 'YYYY-MM-DD', minutos }
export const ahoraBogota = (date = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(date).map((x) => [x.type, x.value]),
  );
  return { dia: `${p.year}-${p.month}-${p.day}`, minutos: +p.hour * 60 + +p.minute };
};

// ¿Toca intentar el reentreno automático de este tenant en este tick?
export const toca = (cfg, ahora, ultimoDia) => {
  if (!cfg?.auto_activo) return false;
  if (ultimoDia === ahora.dia) return false;
  const objetivo = horaAMinutos(cfg.hora) ?? horaAMinutos("03:30");
  return ahora.minutos >= objetivo && ahora.minutos < objetivo + VENTANA_MIN;
};

// El ML devuelve el cuerpo de error como texto JSON {detail}; extrae un mensaje legible.
export const mensajeDeMl = (texto) => {
  try {
    const d = JSON.parse(texto)?.detail;
    if (typeof d === "string") return d;
    if (d) return JSON.stringify(d);
  } catch { /* texto plano */ }
  return String(texto ?? "Error del servicio ML");
};
