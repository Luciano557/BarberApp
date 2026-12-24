import { strict as assert } from "node:assert";
import { appointmentInstantMs, appointmentMinutesUntil, appointmentTimezone } from "./appointment-time.ts";

Deno.test("Buenos Aires conserva la antelación real y el límite de 15 minutos", () => {
  const tz = "America/Argentina/Buenos_Aires";
  assert.equal(appointmentMinutesUntil("2026-11-05", "15:00:00", tz, Date.parse("2026-11-05T15:00:00Z")), 180);
  assert.equal(appointmentMinutesUntil("2026-11-05", "15:00", tz, Date.parse("2026-11-05T17:45:00Z")), 15);
  assert.ok(appointmentMinutesUntil("2026-11-05", "15:00", tz, Date.parse("2026-11-05T17:45:01Z")) < 15);
});

Deno.test("respeta zona de sucursal, respaldo y cambio de día", () => {
  assert.equal(appointmentTimezone("Europe/Madrid", "America/Argentina/Buenos_Aires"), "Europe/Madrid");
  assert.equal(appointmentTimezone(null, "Europe/Madrid"), "Europe/Madrid");
  assert.equal(appointmentInstantMs("2026-11-06", "00:30", "Europe/Madrid"), Date.parse("2026-11-05T23:30:00Z"));
});

Deno.test("resuelve cambios de horario y rechaza horas inexistentes", () => {
  assert.ok(Number.isNaN(appointmentInstantMs("2026-03-08", "02:30", "America/New_York")));
  assert.equal(appointmentInstantMs("2026-11-01", "01:30", "America/New_York"), Date.parse("2026-11-01T05:30:00Z"));
  assert.ok(Number.isNaN(appointmentInstantMs("2026-02-30", "10:00", "UTC")));
});
