// Renderer test on a minimal DOM with LuCI rpc/poll mocks; not a browser or rpcd test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = process.argv[2] || path.join(__dirname, '../htdocs/luci-static/resources/view/homeproxy/multipath.js');

class FakeNode {
  constructor(tagName, namespaceURI, text) {
    this.tagName = tagName;
    this.namespaceURI = namespaceURI;
    this.nodeType = tagName ? 1 : 3;
    this.data = text || '';
    this.attributes = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.style = {};
    this.listeners = {};
    this.value = '';
    const node = this;
    this.classList = {
      contains: name => (node.getAttribute('class') || '').split(/\s+/).includes(name),
      toggle(name, force) {
        const names = new Set((node.getAttribute('class') || '').split(/\s+/).filter(Boolean));
        const on = force === undefined ? !names.has(name) : force;
        if (on) names.add(name); else names.delete(name);
        node.setAttribute('class', [...names].join(' '));
        return on;
      }
    };
  }
  get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.map(child => child.textContent).join(''); }
  set textContent(value) { if (this.nodeType === 3) this.data = String(value); else this.replaceChildren(new FakeNode(null, null, String(value))); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get hidden() { return this.attributes.has('hidden'); }
  set hidden(value) { if (value) this.attributes.set('hidden', ''); else this.attributes.delete('hidden'); }
  get open() { return this.attributes.has('open'); }
  set open(value) { if (value) this.attributes.set('open', ''); else this.attributes.delete('open'); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  removeChild(child) {
    this.childNodes = this.childNodes.filter(node => node !== child);
    child.parentNode = null;
    return child;
  }
  replaceChildren(...children) {
    this.childNodes.forEach(child => { child.parentNode = null; });
    this.childNodes = [];
    children.forEach(child => this.appendChild(child));
  }
  addEventListener(type, listener) { (this.listeners[type] = this.listeners[type] || []).push(listener); }
  fire(type, event = {}) { (this.listeners[type] || []).forEach(listener => listener({ currentTarget: this, target: this, preventDefault() {}, ...event })); }
}

const storage = new Map();
const sandbox = {
  rpc: { declare: () => () => Promise.resolve({ nodes: [] }) },
  view: { extend: value => value },
  poll: { add: (_, interval) => assert.equal(interval, 1) },
  _: value => value,
  document: {
    hidden: false,
    createElement: tag => new FakeNode(tag.toUpperCase(), 'html'),
    createElementNS: (namespace, tag) => new FakeNode(tag, namespace),
    createTextNode: text => new FakeNode(null, null, text)
  },
  window: { localStorage: { getItem: key => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value) } }
};
vm.createContext(sandbox);
vm.runInContext(`String.prototype.format = function(...values) {
  let index = 0;
  return this.replace(/%(0?)(\\d*)([sd])/g, (_, zero, width, type) => {
    const value = values[index++];
    return String(type === 'd' ? Math.trunc(value) : value).padStart(Number(width), zero ? '0' : ' ');
  });
};`, sandbox);
const page = vm.runInContext(`(function() { ${fs.readFileSync(source, 'utf8')} })()`, sandbox);

function all(node, predicate, output = []) {
  if (!node || node.nodeType !== 1) return output;
  if (predicate(node)) output.push(node);
  node.childNodes.forEach(child => all(child, predicate, output));
  return output;
}
const hasClass = name => node => (node.getAttribute('class') || '').split(/\s+/).includes(name);
const byClass = (name, root = page.root) => all(root, hasClass(name));
const text = (node = page.root) => node.textContent;
const visible = node => { for (let n = node; n; n = n.parentNode) if (n.hidden) return false; return true; };
// Label and value of each parameter list and leg detail row.
function rows(label) {
  const output = [];
  for (const dl of all(page.root, node => node.tagName === 'DL'))
    for (let i = 0; i < dl.childNodes.length; i += 2)
      if (text(dl.childNodes[i]) === label) output.push(text(dl.childNodes[i + 1]));
  for (const row of byClass('mp-det-row'))
    if (text(byClass('mp-det-l', row)[0]) === label) output.push(text(byClass('mp-det-v', row)[0]));
  return output;
}
function detailMeter(label) {
  const row = byClass('mp-det-row').find(node => text(byClass('mp-det-l', node)[0]) === label);
  const meter = byClass('mp-meter', row)[0];
  return meter.hidden ? null : { width: meter.firstChild.style.width, tone: meter.firstChild.getAttribute('class') };
}
const number = value => Number(value) || 0;
let tick = Date.now();
function fresh(doc) { tick += 1000; doc.generated_at = new Date(tick).toISOString(); return doc; }
function render(doc = document, extra = {}) {
  page.render({ nodes: [fresh(doc)], ...extra });
  assert.ok(!text().includes('NaN'), 'NaN rendered');
}
function update(doc = document, extra = {}) {
  page.result = { nodes: [fresh(doc)], ...extra };
  page.renderStatus();
  assert.ok(!text().includes('NaN'), 'NaN rendered');
}
const pill = id => {
  const group = byClass('mp-leg-g').find(node => node.getAttribute('aria-label') === 'Details of leg%d'.replace('%d', id));
  return text(all(group, node => (node.getAttribute('class') || '').startsWith('mp-pill-t'))[0]);
};

let document = {
  schema_version: 6, process_started_at: new Date().toISOString(),
  node: { tag: 'mp-out', server_protocol: 17, aggregation_server: '203.0.113.10:39000',
    parameters: { frame_size: 32768, small_flow_mbps: 24, bulk_fallback: false, queue_bytes: 8388608, upload_send_buffer_bytes: 33554432, download_receive_window_bytes: 67108864 },
    memory: { limit_bytes: 1 << 30, used_bytes: 50 << 20, pressure_threshold_bytes: 960 << 20 },
    logical: { state: 'small', connections: 2, upload_states: { small: 2 }, download_states: { bulk: 1, unknown: 1 }, copy_cumulative: { tx_bytes: 1024, rx_bytes: 4096 },
      current: { rx_bytes_per_second: 2500000, tx_bytes_per_second: 12000 },
      udp: { associations: 2, small_up: 1, bulk_up: 1 }, datagrams: { tx_bytes: 8192, rx_bytes: 4096, used_bytes: 1024, parity_rx_bytes: 2048, ack_tx_bytes: 512, ack_rx_bytes: 1536 }, top_flows: [] },
    recovery: { tcp_mask: 3, udp_mask: 3, udp_up: 0, udp_down: 1, create_leg: 0, failover_timeout_ms: 5000, failback_delay_ms: 30000,
      paths: [{ healthy: true, udp_healthy: true, udp_capable: true, udp_rtt_us: 12000, tcp_reply_age_ms: 300, udp_reply_age_ms: 400, stable_ms: 60000,
          datagram_srtt_ms: 30, datagram_rttvar_ms: 4, datagram_loss_out_pct: 0.2, datagram_loss_probe_pct: -1 },
        { healthy: true, udp_healthy: false, udp_capable: false, tcp_reply_age_ms: 200, datagram_srtt_ms: 45, datagram_loss_out_pct: -1, datagram_loss_probe_pct: 1.5 }] },
    legs: [{ id: 0, tag: 'primary', type: 'hysteria2', state: 'carrying', upload_mode: 'all', download_mode: 'small', udp_up: true, udp_queue_drops: 7, udp_rx_copies: 200, udp_rx_first: 150,
        datagram_rx_bytes: 4096, datagram_used_bytes: 1024, current: { rx_bytes_per_second: 2000000, tx_bytes_per_second: 9000 }, peak: { rx_bytes_per_second: 4000000 },
        cumulative: { rx_bytes: 8192, tx_bytes: 2048 }, wire_cumulative: { rx_bytes: 20480, tx_bytes: 6144 }, copy_cumulative: { rx_bytes: 4096, tx_bytes: 1024 }, outstanding_bytes: 1024, pipeline_limit_bytes: 4096 },
      { id: 1, tag: 'booster', type: 'hysteria2', state: 'carrying', upload_mode: 'small', download_mode: 'all', udp_down: true, current: { rx_bytes_per_second: 500000 } }] }
};

if (process.argv[3]) {
  const sample = fs.readFileSync(process.argv[3], 'utf8').split('\n').filter(line => line.includes('STATUS ')).at(-1);
  assert.ok(sample, 'No live status sample');
  document = JSON.parse(sample.slice(sample.indexOf('STATUS ') + 7));
  render();
  // A live sample from the kernel renders every view and section without gaps.
  for (const mode of ['Flow map', 'Control screen', 'Schematic']) {
    all(page.root, node => node.tagName === 'BUTTON' && text(node) === mode)[0].fire('click');
    assert.ok(!text().includes('NaN'), mode);
  }
  for (const label of ['Connections', 'Policy', 'Diagnostics', 'Events', 'Fastest connections', 'Last 60 seconds', 'UDP check loss'])
    assert.ok(text().includes(label), label);
  console.log('PASS: live kernel status sample');
  process.exit(0);
}

// The default view is the flow map, the first of the switch; each leg
// shows its mode, node type and connections, UDP state, and its data and
// all bytes since start (all bytes only from kernels that report them).
render();
assert.deepEqual(all(page.root, node => node.tagName === 'BUTTON' && node.parentNode?.getAttribute?.('role') === 'group' &&
  node.parentNode.getAttribute('aria-label') === 'View').map(text), ['Flow map', 'Control screen', 'Schematic']);
assert.equal(byClass('mp-sankey').length, 1);
assert.equal(byClass('mp-leg-g').length, 2);
const flowLeg = text(byClass('mp-leg-g')[0]);
for (const label of ['leg0', 'primary', '↑All ↓Small · hysteria2 · 0 connections', 'UDP healthy', 'Data ↓8.00 KiB ↑2.00 KiB', 'All ↓20.0 KiB ↑6.00 KiB'])
  assert.ok(flowLeg.includes(label), label + ' in ' + flowLeg);
assert.ok(!text(byClass('mp-leg-g')[1]).includes('All ↓'), text(byClass('mp-leg-g')[1]));
// The schematic: a group per leg in each direction, the router and the server.
all(page.root, node => node.tagName === 'BUTTON' && text(node) === 'Schematic')[0].fire('click');
assert.equal(byClass('mp-diagram').length, 1);
assert.equal(byClass('mp-leg-g').length, 4);
for (const label of ['Multipath Status', 'Schematic', 'Control screen', 'Flow map', 'This router', 'Server', '203.0.113.10:39000', 'Fastest connections', 'Last 60 seconds',
  'Connections', 'Policy', 'Diagnostics', 'Events', 'Health', 'Delay', 'Transfer', 'UDP and copies'])
  assert.ok(text().includes(label), label);
// The node state sits next to the title.
for (const [state, label] of [['small', 'Small flows'], ['bulk', 'Bulk flows'], ['failover', 'Failover active'], ['unavailable', 'Unavailable'], ['idle', 'Idle'], ['small', 'Small flows']]) {
  document.node.logical.state = state;
  update();
  assert.equal(text(byClass('mp-state')[0]), label, state);
}
// Speeds are shown in bits per second.
assert.ok(text().includes('20.0Mbit/s'), 'aggregate download in Mbit/s');
assert.equal(pill(0), 'Carrying traffic');
// Policy and connection rows keep the old content.
assert.deepEqual(rows('Upload'), ['Small 2']);
assert.deepEqual(rows('Download'), ['Bulk 1 · Unknown 1']);
assert.deepEqual(rows('Bulk UDP'), ['Upload leg0 · Download leg1']);
assert.deepEqual(rows('Server protocol'), ['v17']);
assert.ok(rows('UDP associations')[0].startsWith('2 · upload small 1 · bulk 1'));
const modeTable = text(byClass('mp-mode-table')[0]);
assert.ok(modeTable.includes('leg0 · primaryAll flowsSmall flows only') && modeTable.includes('leg1 · boosterSmall flows onlyAll flows'), modeTable);
for (const label of ['Connection send history', 'Unsent data: ceiling · current', 'Send history: ceiling · current', 'Receive window: ceiling · fair share', 'Resends',
  'Early resends: idle leg / tail', 'Small-flow datagrams', 'Copies', 'Small flow rate', 'Bulk flows become small again', 'New connections start on'])
  assert.ok(rows(label).length, label);
// Sections start folded.
assert.ok(all(page.root, node => node.tagName === 'DETAILS').every(node => !node.open));

// Leg details: values with bars and colours.
assert.ok(rows('UDP RTT')[0] === '12 ms', rows('UDP RTT')[0]);
assert.ok(rows('TCP')[0].startsWith('healthy · reply 0.3 s ago'), rows('TCP')[0]);
assert.deepEqual(detailMeter('TCP'), { width: '6.0%', tone: 'mp-m-good' });
assert.deepEqual(rows('UDP queue drops'), ['7']);
assert.ok(byClass('mp-tone-bad').some(node => text(node) === '7'), 'queue drops in red');
assert.ok(rows('UDP copies received')[0] === '200 received · 150 first (75.0%)');
assert.deepEqual(detailMeter('UDP copies received'), { width: '75.0%', tone: 'mp-m-info' });
assert.ok(rows('Datagrams received')[0].includes('new (25.0%)'));
assert.deepEqual(rows('Data since start'), ['↓ 8.00 KiB · ↑ 2.00 KiB']);
assert.deepEqual(rows('All bytes since start'), ['↓ 20.0 KiB · ↑ 6.00 KiB']);
// Error correction parity shows next to the data it protects, only where there is some.
assert.ok(rows('Small-flow datagrams')[0].includes('2.00 KiB parity') && rows('Small-flow datagrams')[0].split('parity').length === 2, rows('Small-flow datagrams')[0]);
assert.deepEqual(rows('Datagram acknowledgements'), ['↓ 1.50 KiB · ↑ 512 B']);
assert.deepEqual(detailMeter('In flight / limit ↑'), { width: '25.0%', tone: 'mp-m-info' });
assert.deepEqual(detailMeter('Speed / peak'), { width: '50.0%', tone: 'mp-m-info' });
assert.ok(text(byClass('mp-detail-sub')[0]).includes('bulk UDP upload'));

// Updates change values in place: the same nodes stay in the page.
const keep = byClass('mp-leg-g')[2]; // leg0 in the download half
const detailRows = byClass('mp-det-row').length;
document.node.legs[0].current.rx_bytes_per_second = 6000000;
update();
assert.equal(byClass('mp-leg-g')[2], keep, 'schematic rebuilt on a value change');
assert.equal(byClass('mp-det-row').length, detailRows);
assert.ok(text(keep).includes('48.0'), 'leg speed updated');

// Selecting a leg shows its details.
byClass('mp-leg-g')[1].fire('click');
assert.ok(text(byClass('mp-card').find(node => byClass('mp-detail-sub', node).length)).startsWith('leg1 · booster'));
assert.deepEqual(rows('UDP')[0], 'TCP-only node');
byClass('mp-leg-g')[0].fire('keydown', { key: 'Enter' });
assert.ok(rows('TCP')[0].startsWith('healthy'));

// Error correction of uploads: the data shards on the leg with the shortest
// datagram round trip, parity on the others; each leg's datagram round trip
// and loss, from acknowledgements or estimated from the checks. Shown once
// this router sent parity.
assert.deepEqual(rows('Error correction ↑'), []);
document.node.logical.datagrams.parity_bytes = 4096;
update();
assert.deepEqual(rows('Error correction ↑'), ['data shards: leg0 · parity: leg1', 'data shards']);
assert.deepEqual(rows('Datagram RTT'), ['30 ms ± 4.0 ms']);
assert.deepEqual(rows('Datagram loss'), ['0.2% (from acknowledgements)']);
byClass('mp-leg-g')[1].fire('click');
assert.deepEqual(rows('Error correction ↑'), ['data shards: leg0 · parity: leg1', 'parity shards']);
assert.deepEqual(rows('Datagram loss'), ['1.5% (estimated from checks)']);
document.node.recovery.paths[1].datagram_srtt_ms = 20;
document.node.recovery.paths[0].datagram_loss_out_pct = 70;
update();
assert.deepEqual(rows('Error correction ↑'), ['data shards: leg1 · parity: leg0', 'data shards, parity as its loss needs']);
byClass('mp-leg-g')[0].fire('keydown', { key: 'Enter' });
assert.deepEqual(rows('Error correction ↑'), ['data shards: leg1 · parity: leg0', 'one parity shard per batch']);
delete document.node.logical.datagrams.parity_bytes;
document.node.recovery.paths[1].datagram_srtt_ms = 45;
document.node.recovery.paths[0].datagram_loss_out_pct = 0.2;
update();
assert.deepEqual(rows('Error correction ↑'), []);

// Health states: unavailable, observing (back, not yet in use), late reply.
document.node.recovery.paths[1] = { healthy: false, udp_healthy: false, udp_capable: true, tcp_reply_age_ms: 9000, last_outage_ms: 65000, unavailable_count: 7,
  last_unavailable_age_ms: 65000, healthy_total_ms: 3600000, unhealthy_total_ms: 400000, udp_unavailable_count: 3,
  udp_probes: 400, udp_probes_lost: 100, udp_probes_recent: 64, udp_probes_recent_lost: 16 };
document.node.recovery.tcp_mask = 1;
update();
assert.equal(pill(1), 'Unavailable 65 s');
byClass('mp-leg-g')[1].fire('click');
assert.ok(rows('Times unavailable')[0].startsWith('7 · unavailable for 01:05') && rows('Times unavailable')[0].endsWith('UDP 3'), rows('Times unavailable')[0]);
assert.deepEqual(rows('UDP check loss'), ['recent 25.0% (16/64) · since start 25.0%']);
assert.deepEqual(detailMeter('UDP check loss'), { width: '50.0%', tone: 'mp-m-bad' });
assert.deepEqual(detailMeter('Healthy / unhealthy time'), { width: '90.0%', tone: 'mp-m-bad' });
assert.ok(text(byClass('mp-events')[0]).includes('No reply for 5.0 s, taken out of use (TCP reply missing)'), text(byClass('mp-events')[0]));
Object.assign(document.node.recovery.paths[1], { healthy: true, udp_healthy: true, tcp_reply_age_ms: 100, stable_ms: 2000, last_outage_ms: 4000 });
update();
assert.equal(pill(1), 'Observing 2.0 s');
assert.ok(text(byClass('mp-events')[0]).includes('Replies again after 4.0 s, observing'));
document.node.recovery.tcp_mask = 3;
update();
assert.equal(pill(1), 'Carrying traffic');
assert.ok(text(byClass('mp-events')[0]).includes('In use again'));
document.node.recovery.paths[0].tcp_reply_age_ms = 3000;
update();
assert.equal(pill(0), 'Reply late 3.0 s');
document.node.recovery.paths[0].tcp_reply_age_ms = 300;

// Stale data: every leg offline and a notice.
page.result = { nodes: [{ ...document, generated_at: '2000-01-01T00:00:00Z' }] };
page.renderStatus();
assert.equal(pill(0), 'Offline');
assert.equal(text(byClass('mp-state')[0]), 'Offline');
assert.ok(text().includes('Multipath status is out of date.'));
assert.ok(page.root.classList.contains('mp-stale'));
update();
assert.ok(!page.root.classList.contains('mp-stale'));

// The remote side: unavailable, stale and historical sender reports.
document.node.logical.remote_sender = { available: false };
update();
for (const label of ['Resends', 'Early resends: idle leg / tail', 'Memory pressure', 'Connection send history'])
  assert.ok(rows(label).every(value => /(?:Download|Server) Unavailable/.test(value)), label);
document.node.logical.remote_sender = { available: true, stale: true, updated_at: new Date().toISOString() };
update();
for (const label of ['Resends', 'Early resends: idle leg / tail', 'Memory pressure', 'Connection send history'])
  assert.ok(rows(label).every(value => value.includes('(stale)')), label);
document.node.logical.remote_sender = { available: true, stale: false };
document.node.legs.forEach(leg => { leg.remote_failure_count = 7; });
update();
assert.deepEqual(rows('Server reports'), ['Totals of closed connections']);
assert.ok(rows('Joins and dials').every(value => value.includes('failures at the server 7')));

// Top flows: states per direction and the split over the legs.
document.node.logical.top_flows = [{ session_id: 'abcd1234', destination: 'example.com:443', age_seconds: 75, upload_state: 'small', download_state: 'bulk', bulk_exits: 2,
  current: { rx_bytes_per_second: 2048, tx_bytes_per_second: 512 }, cumulative: { rx_bytes: 1 << 20, tx_bytes: 1 << 10 },
  legs: [{ rx_bytes_per_second: 1536, tx_bytes_per_second: 512 }, { rx_bytes_per_second: 512, tx_bytes_per_second: 0 }], legs_present: [true, true] },
  { session_id: 'ffff0000', destination: 'chat.example:443', upload_state: 'small', download_state: 'small', current: { rx_bytes_per_second: 100 },
    legs: [{ rx_bytes_per_second: 100 }, { rx_bytes_per_second: 100 }], legs_present: [true, true] }];
update();
const flowRow = byClass('mp-flow').find(node => text(node).includes('example.com'));
assert.ok(text(flowRow).includes('16.4kbit/s') && text(flowRow).includes('4.10kbit/s'), text(flowRow));
const segments = byClass('mp-split', flowRow)[0].childNodes;
assert.deepEqual([segments[0].style.width, segments[1].style.width], ['75.0%', '25.0%']);
assert.equal(byClass('mp-chip-bulk', flowRow)[0].getAttribute('title'), 'Download: Bulk');
assert.ok(byClass('mp-chip-small', flowRow)[0].getAttribute('title').includes('Became small again 2 times'));
const copyRow = byClass('mp-flow').find(node => text(node).includes('chat.example'));
assert.equal(text(byClass('mp-xk', copyRow)[0]), '×2');
assert.ok(byClass('mp-flow').filter(node => node.style.visibility === 'hidden').length === 6, 'empty rows keep their place');
// Without buffer reports (an older sing-box) the schematic says so.
assert.ok(text().includes('this sing-box does not report connection buffers'));
// The schematic shows the busiest connection's buffers and each leg's pointer.
document.node.logical.top_flows[0].send = { buffered_bytes: 40960, unsent_bytes: 8192, inflight_bytes: 32768, window_bytes: 1 << 20, unsent_limit_bytes: 256 << 10, head_wait_ms: 85,
  legs: [{ present: true, lag_bytes: 0, queued_bytes: 4096, inflight_bytes: 16384, pipeline_bytes: 65536, delivery_ms: 45, rtt_ms: 60, datagram: true },
    { present: true, lag_bytes: 16384, queued_bytes: 0, inflight_bytes: 8192, pipeline_bytes: 65536, delivery_ms: 90, rtt_ms: 100 }, { present: false }],
  datagram: { pieces: 3, bytes: 2700, oldest_ms: 85, srtt_ms: 63, rto_ms: 110 }, repairs: { fallback_bytes: 0, datagram_repairs: 4, datagram_stream_bytes: 900, copy_bytes: 2048 } };
document.node.logical.top_flows[0].receive = { readable_bytes: 4096, out_of_order_bytes: 8192, gap_bytes: 12288, window_bytes: 1 << 20, hole_ms: 42,
  legs: [{ present: true, lag_bytes: 0, idle_ms: 3 }, { present: true, lag_bytes: 8192, idle_ms: 2500 }, { present: false, idle_ms: -1 }] };
document.node.logical.top_flows[1].send = { legs: [] };
document.node.logical.top_flows[1].receive = { legs: [] };
update();
const pipeText = text(byClass('mp-pipe')[0]);
for (const label of ['32.0 KiB', 'Unsent', '85 ms', '1.25 MiB', 'UDP', '16.0 KiB / 64.0 KiB · lag 0 B · queued 4.00 KiB', 'delivery 45 ms',
  '8.00 KiB / 64.0 KiB · lag 16.0 KiB · queued 0 B', 'delivery 90 ms', '63 / 110 ms', '3 · 2.64 KiB', '900 B', '2.00 KiB',
  'Missing at the head', '4.00 KiB', '42 ms', 'lag 8.00 KiB · last data 2.5 s ago', 'lag 0 B · last data 3.0 ms ago',
  '40.0 KiB of 1.25 MiB held (3.1%)', '16.0 KiB of 1.00 MiB held (1.6%)', 'window'])
  assert.ok(pipeText.includes(label), label);
// The tapes are drawn to the buffers' capacity: 32 KiB in flight of a 1 MiB
// window and a 256 KiB unsent limit, on a 496-unit tape.
const tape = all(byClass('mp-pipe')[0], node => node.getAttribute('class') === 'mp-tape-fly' && node.getAttribute('height') === '14')[0];
assert.equal(tape.getAttribute('width'), '12.4');
// Each leg's own gauge: 16 of 64 KiB held, 4 of them still queued.
const ownParts = all(byClass('mp-pipe')[0], node => node.getAttribute('height') === '8' && /mp-f-|mp-ptr-queue/.test(node.getAttribute('class') || ''));
assert.deepEqual(ownParts.slice(0, 2).map(node => node.getAttribute('width')), ['16.9', '5.6']);
const flowSelect = byClass('mp-flow-select')[0];
assert.deepEqual(flowSelect.childNodes.map(node => node.getAttribute('value')), ['', 'abcd1234', 'ffff0000']);
assert.ok(text(byClass('mp-card-head').find(node => text(node).includes('Connection pipeline'))).includes('example.com:443'));
flowSelect.fire('change', { target: { value: 'ffff0000' } });
assert.equal(flowSelect.value, 'ffff0000');
assert.ok(text(byClass('mp-card-head').find(node => text(node).includes('Connection pipeline'))).includes('chat.example:443'));
flowSelect.fire('change', { target: { value: '' } });
// A flow that went quiet stays, dimmed, for a few seconds while a row is free.
const flowsBefore = document.node.logical.top_flows;
document.node.logical.top_flows = [flowsBefore[0]];
update();
const quietRow = () => byClass('mp-flow').find(node => node.style.visibility !== 'hidden' && text(node).includes('chat.example'));
assert.ok(quietRow() && quietRow().classList.contains('mp-flow-idle') && text(quietRow()).includes('0bit/s'), 'quiet flow kept');
for (let i = 0; i < 5; i++) update();
assert.ok(!quietRow(), 'quiet flow gone after 5 s');
// No flows: the note sits inside the list, which keeps its height.
document.node.logical.top_flows = [];
for (let i = 0; i < 6; i++) update();
assert.ok(!byClass('mp-flows-empty')[0].hidden && byClass('mp-flows-body').length === 1);
document.node.logical.top_flows = flowsBefore;
update();
// Diagrams are drawn at the width of their card, at least 1000 units.
page.mpMain.clientWidth = 1402;
update();
assert.ok(byClass('mp-diagram')[0].getAttribute('viewBox').startsWith('0 0 1400 '), byClass('mp-diagram')[0].getAttribute('viewBox'));
page.mpMain.clientWidth = 600;
update();
assert.ok(byClass('mp-diagram')[0].getAttribute('viewBox').startsWith('0 0 1000 '));

// The control screen and the flow map; the choice is remembered.
const button = label => all(page.root, node => node.tagName === 'BUTTON' && text(node) === label)[0];
button('Control screen').fire('click');
assert.equal(storage.get('homeproxy.multipath.view'), 'screen');
assert.equal(byClass('mp-hmi').length, 1);
assert.equal(byClass('mp-diagram').length, 0);
assert.ok(text().includes('LEG0') && text().includes('LEG1'));
assert.ok(text(byClass('mp-hmi')[0]).includes('No reply for 5.0 s, taken out of use…'), 'events on the screen');
button('Flow map').fire('click');
assert.equal(byClass('mp-sankey').length, 1);
const bands = all(page.root, node => (node.getAttribute('data-tip') || '').startsWith('example.com:443 → leg'));
assert.equal(bands.length, 2);
assert.ok(all(page.root, node => (node.getAttribute('data-tip') || '').includes('sent on every leg carrying small flows')).length === 2);
assert.ok(text().includes('Other connections and UDP'));
button('Upload').fire('click');
assert.equal(all(page.root, node => (node.getAttribute('data-tip') || '').startsWith('example.com:443 → leg')).length, 1);
render();
assert.equal(byClass('mp-sankey').length, 1, 'view restored from storage');
button('Schematic').fire('click');

// Leg events: dismissal by recording time, provenance, hints.
const leg = document.node.legs[1];
Object.assign(leg, { last_error: 'test failure', last_error_harmless: false, last_error_at: new Date().toISOString(), error_count: 1 });
update();
byClass('mp-leg-g')[1].fire('click');
assert.ok(text().includes('test failure'));
byClass('mp-event-close')[0].fire('click');
assert.ok(!byClass('mp-leg-event').length);
leg.error_count++;
update();
assert.ok(!byClass('mp-leg-event').length);
leg.last_error_at = new Date(Date.now() + 1000).toISOString();
update();
assert.ok(byClass('mp-leg-event').length);
leg.last_error_harmless = true;
update();
assert.ok(!byClass('mp-leg-event').length);
for (const message of ['unexpected EOF', 'connection reset by peer', 'stream 8576 canceled by remote with error code 0']) {
  Object.assign(leg, { last_error: message, last_error_harmless: false, last_error_stage: 'read_data' });
  for (const origin of ['local_endpoint', 'remote_endpoint']) {
    leg.last_error_source = origin;
    update();
    assert.ok(!byClass('mp-leg-event').length, origin + ': ' + message);
  }
  for (const origin of ['unknown', 'transport', undefined]) {
    leg.last_error_source = origin;
    update();
    const box = text(byClass('mp-leg-event')[0]);
    assert.ok(box.includes(message), String(origin) + ': ' + message);
    assert.ok(box.includes(origin === 'transport' ? 'Multipath transport' : 'Unknown'));
  }
}
for (const [message, hint] of [['multipath hello rejected: authentication failed (check psk on both endpoints)', 'pre-shared key'], ['multipath hello rejected: unsupported protocol version (both endpoints must use v17)', 'the same version, v17']]) {
  Object.assign(leg, { last_error: message, last_error_source: 'unknown', last_error_harmless: false, error_count: number(leg.error_count) + 1 });
  update();
  assert.ok(text(byClass('mp-leg-event')[0]).includes(hint), hint);
}
assert.ok(text(byClass('mp-events')[0]).includes('Handshake rejected: multipath hello rejected'), 'leg errors in the event list');

// Notices: version mismatch, no Multipath build, old schema, no data.
document.node.server_protocol = -1;
update();
assert.ok(byClass('mp-notice').map(text).join().includes('the same version, v17') && rows('Server protocol')[0].startsWith('Version mismatch'));
document.node.server_protocol = 17;
document.node.logical.udp = { associations: 1, direct: true };
update();
assert.ok(rows('UDP associations')[0].includes('direct'));
page.render([{ nodes: [fresh(document)] }, { version: '1.14.1' }]);
assert.ok(byClass('mp-notice').map(text).join().includes('is a build without Multipath'));
for (const oldVer of ['1.14.4-multipath-beta11', '1.14.4-multipath-v16b-dev.14']) {
  page.render([{ nodes: [fresh(document)] }, { version: oldVer }]);
  assert.ok(byClass('mp-notice').map(text).join().includes('speaks Multipath protocol v16 or older'), oldVer);
}
for (const curVer of ['1.14.12-multipath2', '1.14.12-multipath2.1', '1.14.4-multipath-v17']) {
  page.render([{ nodes: [fresh(document)] }, { version: curVer }]);
  assert.equal(byClass('mp-notice').length, 0, curVer);
}
page.render({ nodes: [{ ...document, schema_version: 5 }], incompatible_schemas: [5] });
assert.ok(visible(byClass('mp-empty')[0]) && text().includes('No Multipath status to show.'));
assert.ok(text().includes('Status schema 5 is unsupported'));
console.log('PASS: schematic, control screen and flow map; in-place updates; leg details with bars; states unavailable/observing/late/offline; health events; top flows; remote sender states; event dismissal; notices');

// A third leg gets its own row everywhere; missing legs 0/1 still render.
const threeLegs = JSON.parse(JSON.stringify(document));
threeLegs.node.legs = [{ id: 0, tag: 'a' }, { id: 1, tag: 'b' }, { id: 2, tag: 'c', upload_mode: 'backup', download_mode: 'backup', on_demand: true, state: 'on_demand' }];
threeLegs.node.recovery.paths.push({ healthy: true, udp_healthy: true, udp_capable: true });
threeLegs.node.recovery.tcp_mask = 7;
page.render([{ nodes: [fresh(threeLegs)] }, {}]);
assert.equal(byClass('mp-leg-g').length, 6);
assert.equal(pill(2), 'Connects when needed');
assert.ok(text(byClass('mp-mode-table')[0]).includes('leg2 · cBackup onlyBackup only'));
threeLegs.node.legs = [{ id: 0, tag: 'a' }];
page.render([{ nodes: [fresh(threeLegs)] }, {}]);
assert.equal(byClass('mp-leg-g').length, 4);
assert.equal(pill(1), 'No data');
for (const mode of ['Control screen', 'Flow map']) {
  button(mode).fire('click');
  assert.ok(!text().includes('NaN'), mode);
}
console.log('PASS: extra legs and missing legs in every view');
