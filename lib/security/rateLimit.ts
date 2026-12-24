import { createHmac } from "node:crypto";

import { createSupabaseAdmin } from "@/lib/supabase/admin";

type RateLimitOptions = {
  ruta: string;
  limite: number;
  ventanaSegundos: number;
};

type RateLimitResultado = {
  permitido: boolean;
  restantes: number;
  reiniciaEn: Date;
  retryAfter: number;
};

type RateLimitRpcRow = {
  permitido: boolean;
  restantes: number;
  reinicia_en: string;
};

function obtenerIp(request: Request) {
  const vercelForwardedFor =
    request.headers.get("x-vercel-forwarded-for");

  if (vercelForwardedFor) {
    return vercelForwardedFor
      .split(",")[0]
      .trim();
  }

  const forwardedFor =
    request.headers.get("x-forwarded-for");

  if (forwardedFor) {
    return forwardedFor
      .split(",")[0]
      .trim();
  }

  const realIp =
    request.headers.get("x-real-ip");

  if (realIp) {
    return realIp.trim();
  }

  return "localhost";
}

function anonimizarIp(ip: string) {
  const secret =
    process.env.RATE_LIMIT_SECRET;

  if (!secret) {
    throw new Error(
      "Falta RATE_LIMIT_SECRET en las variables de entorno."
    );
  }

  return createHmac(
    "sha256",
    secret
  )
    .update(ip)
    .digest("hex");
}

export async function comprobarRateLimit(
  request: Request,
  options: RateLimitOptions
): Promise<RateLimitResultado> {
  const ip = obtenerIp(request);
  const clave = anonimizarIp(ip);

  const supabase =
    createSupabaseAdmin();

  const { data, error } =
    await supabase.rpc(
      "consumir_rate_limit",
      {
        p_clave: clave,
        p_ruta: options.ruta,
        p_limite: options.limite,
        p_ventana_segundos:
          options.ventanaSegundos,
      }
    );

  if (error) {
    console.error(
      "Error en rate limit:",
      error
    );

    throw new Error(
      "No fue posible comprobar el límite de solicitudes."
    );
  }

  const resultado =
    (
      data as RateLimitRpcRow[] | null
    )?.[0];

  if (!resultado) {
    throw new Error(
      "Respuesta inválida del rate limit."
    );
  }

  const reiniciaEn =
    new Date(resultado.reinicia_en);

  const retryAfter =
    Math.max(
      1,
      Math.ceil(
        (
          reiniciaEn.getTime() -
          Date.now()
        ) / 1000
      )
    );

  return {
    permitido:
      resultado.permitido,

    restantes:
      Number(resultado.restantes),

    reiniciaEn,

    retryAfter,
  };
}