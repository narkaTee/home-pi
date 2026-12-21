#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { websocket } from "./api.mjs";

// Demo registry identifiers are stable even if Home Assistant renames an entity.
const fixtures = [
  { id: "light_1", area: "Bedroom" },
  { id: "light_3", area: "Kitchen" },
];

async function findLights(call) {
  const [devices, entities] = await Promise.all([
    call("config/device_registry/list"),
    call("config/entity_registry/list"),
  ]);
  return fixtures.map(({ id, area }) => {
    const device = devices.find(({ identifiers }) =>
      identifiers.some(([domain, identifier]) => domain === "demo" && identifier === id),
    );
    const lights = entities.filter((entity) =>
      device && entity.device_id === device.id && entity.platform === "demo" && entity.entity_id.startsWith("light."),
    );
    assert.equal(lights.length, 1, `Expected one demo light for ${id}`);
    assert.ok(!lights[0].disabled_by, `${lights[0].entity_id} is disabled`);
    return { area, device, entity: lights[0] };
  });
}

async function configure(call) {
  const lights = await findLights(call);
  const areas = await call("config/area_registry/list");
  for (const { area, device, entity } of lights) {
    const { area_id } = areas.find(({ name }) => name.toLowerCase() === area.toLowerCase()) ??
      await call("config/area_registry/create", { name: area });
    if (device.area_id !== area_id) {
      await call("config/device_registry/update", { device_id: device.id, area_id });
    }
    if (entity.area_id) {
      await call("config/entity_registry/update", { entity_id: entity.entity_id, area_id: null });
    }
  }
  await call("homeassistant/expose_entity", {
    assistants: ["conversation"],
    entity_ids: lights.map(({ entity }) => entity.entity_id),
    should_expose: true,
  });
  for (const { area, entity } of lights) console.log(`${entity.entity_id} → ${area} (exposed to Assist)`);
}

const [dir, port] = process.argv.slice(2);
try {
  assert.ok(dir && port, "Usage: fixtures.mjs HAOS_DIR HAOS_WEB_PORT");
  const token = (await readFile(join(dir, "api-token"), "utf8")).trim();
  assert.ok(token, "Missing Home Assistant API token");
  await websocket(`http://127.0.0.1:${port}`, token, configure);
} catch (error) {
  console.error(`HAOS fixtures: ${error.message}`);
  process.exitCode = 1;
}
