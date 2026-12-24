import { strict as assert } from "node:assert";
import { seed, tables, updates } from "./fixtures/appointment-supabase.ts";

type Handler = (req: Request) => Promise<Response>;
const handlers: Handler[] = [];
const serve = Object.getOwnPropertyDescriptor(Deno, "serve")!;
try {
  Object.defineProperty(Deno, "serve", { configurable: true, value: (handler: Handler) => handlers.push(handler) });
  await import("../functions/get-my-turnos-by-phone/index.ts");
  await import("../functions/cancel-turno/index.ts");
  await import("../functions/reschedule-turno/index.ts");
} finally {
  Object.defineProperty(Deno, "serve", serve);
}
const [list, cancel, reschedule] = handlers;
const phone = "+541123456789";

function resetFixtures() {
  const branch = { id: "branch", organization_id: "org", timezone: "America/Argentina/Buenos_Aires", activa: true };
  const turno = {
    id: "early", organization_id: "org", sucursal_id: "branch", barbero_id: "barber", servicio_id: "service",
    cliente_telefono: phone, cliente_nombre: "Cliente", estado: "confirmado", fecha: "2026-11-05",
    hora_inicio: "15:00:00", hora_fin: "15:30:00", sucursales: { nombre: "Centro", timezone: branch.timezone },
    barberos: { nombre: "Barbero", apellido: "Prueba" }, servicios: { nombre: "Corte", precio: 1000, duracion_min: 30 },
  };
  seed({
    organizations: [{ id: "org", timezone: "America/Argentina/Buenos_Aires" }],
    sucursales: [branch], servicios: [{ id: "service", duracion_min: 30 }],
    agenda_config: [{ organization_id: "org", sucursal_id: "branch", cancelacion_limite_min: 15,
      modificacion_limite_min: 15, anticipacion_minima_reserva_min: 30, duracion_base_min: 30 }],
    turnos: [turno, { ...turno, id: "late", hora_inicio: "12:10:00", hora_fin: "12:40:00" }],
    horarios_trabajo: [{ organization_id: "org", sucursal_id: "branch", dia_semana: 4, activo: true,
      barbero_id: null, hora_inicio: "09:00", hora_fin: "20:00" }],
  });
}

async function call(handler: Handler, body: Record<string, unknown>) {
  return await handler(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }));
}

async function withClock(test: () => Promise<void>) {
  const RealDate = Date;
  const instant = RealDate.parse("2026-11-05T15:00:00Z");
  class FixedDate extends RealDate {
    constructor(value?: string | number | Date) {
      super(value === undefined ? instant : value instanceof RealDate ? value.getTime() : value);
    }
    static override now() { return instant; }
  }
  globalThis.Date = FixedDate as DateConstructor;
  resetFixtures();
  try { await test(); } finally { globalThis.Date = RealDate; }
}

Deno.test("el listado habilita tres horas antes y bloquea diez minutos antes", () => withClock(async () => {
  const response = await call(list, { organization_id: "org", telefono: phone });
  assert.equal(response.status, 200);
  const { turnos } = await response.json();
  assert.deepEqual(turnos.map((t: any) => [t.id, t.puede_cancelar, t.puede_reprogramar]),
    [["early", true, true], ["late", false, false]]);
}));

Deno.test("el listado usa la zona de la sucursal cuando difiere de la organización", () => withClock(async () => {
  for (const turno of tables.turnos) turno.sucursales.timezone = "Europe/Madrid";
  tables.sucursales[0].timezone = "Europe/Madrid";
  tables.turnos[0].hora_inicio = "13:00:00";
  const response = await call(list, { organization_id: "org", telefono: phone });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).turnos, []);
}));

Deno.test("cancelación vuelve a validar el límite y la propiedad", () => withClock(async () => {
  assert.equal((await call(cancel, { turno_id: "late", telefono: phone })).status, 400);
  assert.equal((await call(cancel, { turno_id: "early", telefono: "+541198765432" })).status, 403);
  assert.equal((await call(cancel, { turno_id: "early", telefono: phone })).status, 200);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].values.estado, "cancelado");
}));

Deno.test("reprogramación respeta el límite y guarda un horario disponible", () => withClock(async () => {
  const change = { telefono: phone, nueva_fecha: "2026-11-05", nueva_hora_inicio: "16:00" };
  assert.equal((await call(reschedule, { ...change, turno_id: "late" })).status, 400);
  assert.equal((await call(reschedule, { ...change, turno_id: "early" })).status, 200);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].values.hora_inicio, "16:00");
}));
