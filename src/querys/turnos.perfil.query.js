// Datos propios de cada persona en Entrega de turnos (extensión, dirección, firma). La identidad sale de usu_usuario.

export const obtener = `
  SELECT u.cod, u.usuario, u.pnombre, u.snombre, u.papellido, u.sapellido, u.email,
         tu.extension, tu.direccion, tu.departamento, tu.ciudad, tu.firma_imagen
  FROM usu_usuario u
  LEFT JOIN "SphaerAI_turnos_usuario" tu ON tu.usuario_cod = u.cod
  WHERE u.cod = $1`;

export const guardarDatos = `
  INSERT INTO "SphaerAI_turnos_usuario" (usuario_cod, extension, direccion, departamento, ciudad)
  VALUES ($1, $2, $3, $4, $5)
  ON CONFLICT (usuario_cod) DO UPDATE SET extension = EXCLUDED.extension, direccion = EXCLUDED.direccion,
    departamento = EXCLUDED.departamento, ciudad = EXCLUDED.ciudad`;

/** Guarda (o quita, con null) la ruta de la firma sin tocar los demás datos. */
export const guardarFirma = `
  INSERT INTO "SphaerAI_turnos_usuario" (usuario_cod, firma_imagen) VALUES ($1, $2)
  ON CONFLICT (usuario_cod) DO UPDATE SET firma_imagen = EXCLUDED.firma_imagen`;
