import { json, randomPin, serviceClient } from "../_shared/deviceAuth.ts";

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const deviceId = String(body?.deviceId ?? "").trim().toLowerCase();
  if (!deviceId || deviceId.length > 128) {
    return json({ status: "DEVICE_DENIED" }, 403);
  }

  const supabase = serviceClient();
  const { data: device, error } = await supabase
    .from("director_devices")
    .select("id, device_name, device_id, is_active")
    .eq("device_id", deviceId)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !device) {
    return json({ status: "DEVICE_DENIED" }, 403);
  }

  const pin = randomPin();
  const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();

  const { error: updateError } = await supabase
    .from("director_devices")
    .update({ current_pin: pin, pin_expires_at: expiresAt, last_seen_at: new Date().toISOString() })
    .eq("id", device.id)
    .eq("is_active", true);

  if (updateError) {
    console.error("[device-auth-init] update failed", updateError.message);
    return json({ error: "internal_error" }, 500);
  }

  return json({
    status: "DEVICE_VERIFIED",
    deviceName: device.device_name ?? "ПК директора",
    pin,
  });
});
