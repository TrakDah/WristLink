// The connection to MSFS 2024 through node-simconnect: no SimConnect.dll. Reconnects by itself.
// Commands are never queued: without a connection they are refused, so nothing can be sent late.
import { open, Protocol, SimConnectConstants, SimConnectDataType, SimConnectPeriod } from 'node-simconnect';

export const COMMANDS = ['ack', 'pause', 'resume'];
export const VARS = [
  ['altitude_ft', 'INDICATED ALTITUDE', 'feet'],
  ['ground_speed_kt', 'GROUND VELOCITY', 'knots'],
  ['heading_deg', 'PLANE HEADING DEGREES MAGNETIC', 'degrees'],
  ['autopilot', 'AUTOPILOT MASTER', 'Bool'],
  ['sim_rate', 'SIMULATION RATE', 'number'],
  ['fuel_percent', 'FUEL TOTAL QUANTITY PERCENT', 'percent'],
];
const NOT_CONNECTED = 'Simulator not connected; start MSFS and retry';
const PRIORITY_HIGHEST = 1, GROUP_IS_PRIORITY = 16;
const REQUEST = 100, DEFINITION = 20, PAUSE_STATE = 50;
const ACTIVE_PAUSE = 4;   // Pause_EX1 flag; PAUSE_ON and PAUSE_OFF do not control Active Pause
const REPEAT_MS = 1500;

function reason(error) {
  if (['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE'].includes(error?.code)) return NOT_CONNECTED;
  if (['EACCES', 'EPERM'].includes(error?.code)) return 'Access to MSFS denied; run MSFS and WristLink as the same user';
  if (/timeout/i.test(error?.message)) return 'MSFS did not answer; retrying';
  return `Cannot connect to MSFS: ${error?.message ?? error}`;
}

export class Sim {
  /** address: { host, port } for tests; otherwise node-simconnect finds the simulator on this PC. */
  constructor({ cfg, log, address, reconnectMs = 5000, pollMs = 1000, maxAgeMs = 5000, openMs = 10_000 }) {
    Object.assign(this, { cfg, log, address, reconnectMs, pollMs, maxAgeMs, openMs });
    this.handle = null;
    this.running = false;
    this.error = NOT_CONNECTED;
    this.logged = null;
    this.values = new Map();
    this.paused = false;
    this.toggled = { at: -Infinity, key: null };
  }

  get connected() { return this.handle !== null; }

  /** Why the simulator cannot be used right now, or null when it can. */
  problem() { return this.connected ? null : this.running ? this.error : 'Receiver stopping'; }

  start() {
    if (this.running) return;
    this.running = true;
    this.error = NOT_CONNECTED;
    this.connect();
  }

  stop() {
    this.running = false;
    clearTimeout(this.retry);
    this.drop('Receiver stopping');
  }

  async connect() {
    const attempt = this.attempt = Symbol('attempt');
    const current = () => this.running && this.attempt === attempt;
    let timer;
    try {
      const opening = open('WristLink', Protocol.SunRise, this.address);
      // A connection that arrives after it was given up is closed, never used.
      opening.then(({ handle }) => { if (this.handle !== handle && (!current() || timer === null)) handle.close(); }, () => {});
      const late = new Promise((_, reject) => { timer = setTimeout(() => { timer = null; reject(new Error('Open timeout')); }, this.openMs); });
      const { handle, recvOpen } = await Promise.race([opening, late]);
      clearTimeout(timer);
      if (!current()) { handle.close(); return; }
      try { this.use(handle, recvOpen); } catch (e) { if (this.handle !== handle) handle.close(); throw e; }
    } catch (e) {
      clearTimeout(timer);
      if (current()) this.drop(reason(e));
    }
  }

  use(handle, info) {
    const requests = new Map();   // send id -> what it was, to explain an exception
    const lost = (why) => { if (this.handle === handle) this.drop(why); };
    handle.on('quit', () => lost(NOT_CONNECTED));
    handle.on('close', () => lost(NOT_CONNECTED));
    handle.on('error', (e) => lost(reason(e)));
    handle.on('exception', (e) => this.log(`Simulator exception: ${e.exceptionName} (${requests.get(e.sendId) ?? `request ${e.sendId}`})`));
    handle.on('simObjectData', (d) => {
      const i = d.requestID - REQUEST;
      if (this.handle !== handle || !VARS[i] || d.defineID !== DEFINITION + i || d.defineCount !== 1) return;
      const value = d.data.readFloat64();
      if (Number.isFinite(value)) this.values.set(VARS[i][0], { value, at: performance.now() });
    });
    handle.on('event', (e) => {
      if (this.handle !== handle || e.clientEventId !== PAUSE_STATE) return;
      this.log(`Simulator pause state: ${e.data}`);
      this.paused = (e.data & ~ACTIVE_PAUSE) !== 0;
    });
    // MSFS answers with the current state at once, then on every change.
    requests.set(handle.subscribeToSystemEvent(PAUSE_STATE, 'Pause_EX1'), 'pause state');
    COMMANDS.forEach((key, i) => {
      const event = this.cfg[`${key}_event`];
      requests.set(handle.mapClientEventToSimEvent(i + 1, event), `event ${event}`);
    });
    VARS.forEach(([, name, unit], i) => {
      requests.set(handle.addToDataDefinition(DEFINITION + i, name, unit, SimConnectDataType.FLOAT64), `variable ${name}`);
    });
    this.handle = handle;
    this.logged = null;
    this.log(`Simulator connected: ${info.applicationName} ${info.applicationVersionMajor}.${info.applicationVersionMinor}`);
    const poll = () => VARS.forEach((_, i) => {
      if (this.handle === handle) handle.requestDataOnSimObject(REQUEST + i, DEFINITION + i, SimConnectConstants.OBJECT_ID_USER, SimConnectPeriod.ONCE);
    });
    this.poll = setInterval(poll, this.pollMs);
    poll();
  }

  /** Forget the connection and, unless stopped, try again later. */
  drop(why) {
    const handle = this.handle;
    this.handle = null;
    this.values.clear();
    this.paused = false;
    this.toggled = { at: -Infinity, key: null };
    this.error = why;
    clearInterval(this.poll);
    clearTimeout(this.retry);
    if (handle) { this.log('Simulator disconnected'); handle.close(); }
    if (!this.running) return;
    // Retries repeat every few seconds; log a reason only when it changes.
    if (why !== this.logged) { this.log(`SimConnect: ${why}`); this.logged = why; }
    this.retry = setTimeout(() => this.connect(), this.reconnectMs);
  }

  send(key) {
    const problem = this.problem();
    if (problem) throw new Error(`Command was NOT sent: ${problem}`);
    this.handle.transmitClientEvent(SimConnectConstants.OBJECT_ID_USER, COMMANDS.indexOf(key) + 1, 0, PRIORITY_HIGHEST, GROUP_IS_PRIORITY);
    if (key !== 'ack') this.paused = key === 'pause';   // until MSFS reports otherwise
  }

  /** The PAUSE button: pauses, or resumes when MSFS is paused. Returns what was sent. */
  togglePause() {
    // The same tap delivered twice must not undo itself.
    const repeated = performance.now() - this.toggled.at < REPEAT_MS;
    const key = repeated ? this.toggled.key : this.paused ? 'resume' : 'pause';
    this.send(key);
    if (!repeated) this.toggled = { at: performance.now(), key };
    return key;
  }

  telemetry() {
    const problem = this.problem();
    if (problem) throw new Error(problem);
    const oldest = performance.now() - this.maxAgeMs;
    const data = Object.fromEntries([...this.values].filter(([, v]) => v.at > oldest).map(([k, v]) => [k, v.value]));
    if (!Object.keys(data).length) throw new Error('No fresh flight data; load a flight and retry');
    return data;
  }
}
