import { createClient } from "npm:@supabase/supabase-js@2";

export function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomHex(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomPin(): string {
  const n = 100000 + Math.floor(Math.random() * 900000);
  return String(n);
}

export function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

export type DirectorDevice = {
  id: number;
  device_name: string | null;
  device_id: string;
  is_active: boolean;
  current_pin: string | null;
  pin_expires_at: string | null;
  session_token_hash: string | null;
};

export function getDeviceHeaders(req: Request): { deviceId: string; sessionToken: string } {
  return {
    deviceId: (req.headers.get("X-Device-ID") || req.headers.get("x-device-id") || "").trim(),
    sessionToken: (req.headers.get("X-Session-Token") || req.headers.get("x-session-token") || "").trim(),
  };
}

/**
 * Middleware защиты всех роутов дашборда:
 * Проверяет заголовки X-Device-ID и X-Session-Token по таблице director_devices
 * (is_active = true и совпадение session_token_hash). При несовпадении — 403.
 */
export async function requireDirectorSession(req: Request): Promise<
  | { ok: true; device: DirectorDevice }
  | { ok: false; response: Response }
> {
  const { deviceId, sessionToken } = getDeviceHeaders(req);
  if (!deviceId || !sessionToken) {
    return { ok: false, response: json({ error: "forbidden" }, 403) };
  }

  const tokenHash = await sha256Hex(sessionToken);
  const supabase = serviceClient();
  const { data, error } = await supabase
    .from("director_devices")
    .select("id, device_name, device_id, is_active, current_pin, pin_expires_at, session_token_hash")
    .eq("device_id", deviceId)
    .eq("session_token_hash", tokenHash)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !data) {
    return { ok: false, response: json({ error: "forbidden" }, 403) };
  }

  return { ok: true, device: data as DirectorDevice };
}
