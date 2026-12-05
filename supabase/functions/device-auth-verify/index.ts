import { json, randomHex, serviceClient, sha256Hex } from "../_shared/deviceAuth.ts";

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const deviceId = String(body?.deviceId ?? "").trim().toLowerCase();
  const pin = String(body?.pin ?? "").trim();
  if (!deviceId || !/^\d{6}$/.test(pin)) {
    return json({ error: "unauthorized" }, 401);
  }

  const supabase = serviceClient();
  const { data: device, error } = await supabase
    .from("director_devices")
    .select("id, device_id, is_active, current_pin, pin_expires_at")
    .eq("device_id", deviceId)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !device) {
    return json({ error: "unauthorized" }, 401);
  }

  const now = Date.now();
  const expiresAt = device.pin_expires_at ? new Date(device.pin_expires_at).getTime() : 0;
  if (device.current_pin !== pin || !expiresAt || expiresAt <= now) {
    await supabase
      .from("director_devices")
      .update({ current_pin: null, pin_expires_at: null })
      .eq("id", device.id);
    return json({ error: "unauthorized" }, 401);
  }

  const sessionToken = randomHex(32);
  const sessionTokenHash = await sha256Hex(sessionToken);

  const { error: updateError } = await supabase
    .from("director_devices")
    .update({
      current_pin: null,
      pin_expires_at: null,
      session_token_hash: sessionTokenHash,
      last_seen_at: new Date().toISOString(),
    })
    .eq("id", device.id)
    .eq("is_active", true)
    .eq("current_pin", pin);

  if (updateError) {
    console.error("[device-auth-verify] update failed", updateError.message);
    return json({ error: "internal_error" }, 500);
  }

  return json({ sessionToken });
});
