const DEMO = { altitude_ft: 35000, ground_speed_kt: 482, heading_deg: 274, autopilot: 1, sim_rate: 1, fuel_percent: 62 };
const FORMAT = [
  ['Altitude', 'altitude_ft', ' ft', 0], ['Ground speed', 'ground_speed_kt', ' kt', 0], ['Magnetic heading', 'heading_deg', '°', 0],
  ['Sim rate', 'sim_rate', '×', 1], ['Fuel', 'fuel_percent', '%', 0],
];

/** The STATUS reply. The shortcuts show message as it is. */
export function flightStatus(sim, demo) {
  const data = demo ? DEMO : sim.telemetry();
  const lines = [demo ? 'DEMO — sample data' : 'Flight status'];
  for (const [label, key, unit, digits] of FORMAT) lines.push(`${label}: ${key in data ? data[key].toFixed(digits) + unit : 'unavailable'}`);
  lines.push(`Autopilot: ${'autopilot' in data ? (data.autopilot ? 'ON' : 'OFF') : 'unavailable'}`);
  return { message: lines.join('\n'), data, demo };
}
