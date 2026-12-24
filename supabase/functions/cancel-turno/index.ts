import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { canonicalPhoneOrNull } from "../_shared/phone.ts";
import { formatMinutesToText } from "../_shared/formatMinutes.ts";
import { appointmentMinutesUntil, appointmentTimezone } from "../_shared/appointment-time.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { turno_id, motivo, telefono } = body;

    if (!turno_id || !telefono) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const phone = canonicalPhoneOrNull(telefono);
    if (!phone) {
      return new Response(JSON.stringify({ error: "Invalid phone" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: turno, error: turnoError } = await supabase
      .from("turnos")
      .select("id, cliente_telefono, estado, fecha, hora_inicio, organization_id, sucursal_id")
      .eq("id", turno_id)
      .single();

    if (turnoError || !turno) {
      return new Response(JSON.stringify({ error: "Turno not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (turno.cliente_telefono !== phone) {
      return new Response(JSON.stringify({ error: "Not authorized for this turno" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!["pendiente", "confirmado"].includes(turno.estado)) {
      return new Response(JSON.stringify({ error: "Turno cannot be cancelled in current state" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const [orgRes, configRes, branchRes] = await Promise.all([
      supabase.from("organizations").select("timezone").eq("id", turno.organization_id).single(),
      supabase.from("agenda_config").select("cancelacion_limite_min").eq("organization_id", turno.organization_id).eq("sucursal_id", turno.sucursal_id).maybeSingle(),
      supabase.from("sucursales").select("timezone").eq("organization_id", turno.organization_id).eq("id", turno.sucursal_id).single(),
    ]);

    if (orgRes.error || configRes.error || branchRes.error) throw orgRes.error || configRes.error || branchRes.error;
    const timezone = appointmentTimezone(branchRes.data?.timezone, orgRes.data?.timezone);
    const limiteMin = (configRes.data as any)?.cancelacion_limite_min ?? 120;

    const minutesUntil = appointmentMinutesUntil(turno.fecha, turno.hora_inicio, timezone, Date.now());

    if (!Number.isFinite(minutesUntil) || minutesUntil <= 0) {
      return new Response(JSON.stringify({ error: "Cannot cancel a past turno" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (minutesUntil < limiteMin) {
      return new Response(JSON.stringify({
        error: "cancel_limit",
        message: `Solo podés cancelar con al menos ${formatMinutesToText(limiteMin)} de anticipación.`,
      }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: updateError } = await supabase
      .from("turnos")
      .update({
        estado: "cancelado",
        cancelado_at: new Date().toISOString(),
        cancelado_motivo: motivo?.trim() || null,
      })
      .eq("id", turno_id);

    if (updateError) {
      console.error("cancel-turno update error:", updateError);
      return new Response(JSON.stringify({ error: "Failed to cancel" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("cancel-turno error:", e);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
