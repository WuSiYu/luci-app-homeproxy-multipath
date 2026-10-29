// Renderer smoke test with LuCI DOM/poll mocks; not a browser or rpcd test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = process.argv[2] || path.join(__dirname, '../htdocs/luci-static/resources/view/homeproxy/multipath.js');
const storage = new Map();
const sandbox = {
  rpc: { declare: () => () => Promise.resolve({ nodes: [] }) },
  view: { extend: value => value },
  poll: { add: (_, interval) => assert.equal(interval, 1) },
  dom: { content: (node, children) => { node.children = children; } },
  _: value => value,
  E: (tag, attrs, children) => ({ tag, attrs: Array.isArray(attrs) ? {} : attrs || {}, children: children || (Array.isArray(attrs) ? attrs : []) }),
  window: { localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } }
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
function flatten(node) {
  if (node == null) return '';
  if (Array.isArray(node)) return node.map(flatten).join('');
  if (typeof node !== 'object') return String(node);
  return flatten(node.children);
}
function findNodes(node, predicate) {
  if (node == null || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(child => findNodes(child, predicate));
  return [...(predicate(node) ? [node] : []), ...findNodes(node.children, predicate)];
}
function rows(label) {
  return findNodes(page.root, node => node.tag === 'dl').flatMap(dl => {
    const output = [];
    for (let i = 0; i < dl.children.length; i += 2)
      if (flatten(dl.children[i]) === label) output.push(flatten(dl.children[i + 1]));
    return output;
  });
}
const number = value => Number(value) || 0;
function render(doc = document, extra = {}) {
  page.render({ nodes: [doc], ...extra });
  assert.ok(!JSON.stringify(page.root).includes('NaN'));
}
let document = {
  schema_version: 5, generated_at: new Date().toISOString(), process_started_at: new Date().toISOString(),
  node: { tag: 'mp-out', parameters: { frame_size: 65536, upload: { aggregation_enabled: false, effective_send_buffer_bytes: 33554432 }, download: { aggregation_enabled: true, leg0_traffic_saving: true, effective_receive_window_bytes: 67108864 } }, logical: { upload_states: { leg0: 2 }, download_states: { leg1: 1, unknown: 1 } }, legs: [{ id: 0, tag: 'primary' }, { id: 1, tag: 'booster' }] }
};
if (process.argv[3]) {
  const sample = fs.readFileSync(process.argv[3], 'utf8').split('\n').filter(line => line.includes('STATUS ')).at(-1);
  assert.ok(sample, 'No live status sample');
  document = JSON.parse(sample.slice(sample.indexOf('STATUS ') + 7));
}
render();
const rendered = JSON.stringify(page.root);
for (const text of ['Connection send history', 'In flight / limit', 'Writer queue', 'Feedback frames', 'Repairs', 'Opportunistic / tail reinjection', 'Local memory regions', 'Fair shares', 'Unsent data: ceiling · live', 'Send history: ceiling · live', 'Receive window: ceiling · fair share', '1. leg0 is the bottleneck', 'leg1 · Secondary', '16 KiB pages', 'Remote scheduler estimate', 'Upload modes', 'Download modes', 'Upload policy', 'Download policy', 'Activation: 1 OR 2 OR 3', 'Feedback RTT', 'Probe RTT (active flows)', 'Probe health (active flows)']) assert.ok(rendered.includes(text), text);
assert.ok(!rendered.includes('Automatic delivery-based scheduling'));
assert.ok(!rendered.includes('Local TX policy'));
assert.ok(!rendered.includes('Queue utilization:'));
assert.ok(!rendered.includes('Sender replay'));
assert.ok(!rendered.includes('NaN'));
assert.ok(findNodes(page.root, node => node.tag === 'details').length >= 8);
assert.ok(findNodes(page.root, node => node.attrs?.class === 'mp-params-segment').length > 10);
assert.ok(findNodes(page.root, node => node.tag === 'dt').every(node => node.attrs.title));

document.generated_at = new Date().toISOString();
document.node.logical.remote_sender = { available: false };
render();
for (const label of ['Repairs', 'Opportunistic / tail reinjection', 'Memory pressure', 'Connection send history', 'Writer state', 'Writer queue', 'In flight / limit'])
  assert.ok(rows(label).every(value => /(?:Download|Remote) Unavailable/.test(value)), label);
assert.ok(rows('Unsent data: ceiling · live').some(value => value.endsWith('Unavailable')));
assert.ok(rows('Remote scheduler estimate').every(value => value === 'Unavailable'));

document.node.logical.remote_sender = { available: true, stale: true, updated_at: new Date().toISOString() };
render();
for (const label of ['Repairs', 'Opportunistic / tail reinjection', 'Memory pressure', 'Connection send history', 'Remote scheduler estimate'])
  assert.ok(rows(label).every(value => value.includes('(stale)')), label);
document.node.logical.remote_sender.stale = false;
document.node.legs.forEach(leg => { leg.remote_delivery_bytes_per_second = 0; });
render();
assert.ok(rows('Remote scheduler estimate').every(value => value === 'No delivery sample'));
delete document.node.logical.remote_sender.updated_at;
document.node.legs.forEach(leg => { leg.remote_failure_count = 7; });
render();
assert.deepEqual(rows('Remote sender status'), ['Historical totals only']);
assert.ok(rows('Leg lifecycle').every(value => value.includes('remote failures 7')));
assert.ok(rows('Memory pressure')[0].includes('Remote Unavailable'));
assert.ok(rows('In flight / limit').every(value => value.includes('Download Unavailable')));
document.node.logical.remote_sender.updated_at = new Date().toISOString();
document.generated_at = '2000-01-01T00:00:00Z';
render();
assert.ok(rows('Memory pressure')[0].includes('(stale)'));
document.generated_at = new Date().toISOString();

const leg = document.node.legs[1];
Object.assign(leg, { last_error: 'test failure', last_error_harmless: false, last_error_at: new Date().toISOString(), error_count: 1 });
render();
const button = findNodes(page.root, node => node.attrs?.class === 'mp-event-close').at(-1);
assert.ok(button);
button.attrs.click({ currentTarget: { closest: () => ({ remove() {} }) } });
render();
assert.ok(!flatten(page.root).includes('test failure'));
// Harmless events advance the count while the visible event stays dismissed.
leg.error_count++;
render();
assert.ok(!flatten(page.root).includes('test failure'));
// The same failure recorded again is a new event.
leg.last_error_at = new Date(Date.now() + 1000).toISOString();
render();
assert.ok(flatten(page.root).includes('test failure'));
leg.last_error_harmless = true;
render();
assert.ok(!flatten(page.root).includes('test failure'));

// Identical errors must be filtered by explicit provenance, not wording.
for (const message of ['unexpected EOF', 'connection reset by peer', 'stream 8576 canceled by remote with error code 0']) {
  Object.assign(leg, { last_error: message, last_error_harmless: false, last_error_stage: 'read_data' });
  for (const source of ['local_endpoint', 'remote_endpoint']) {
    leg.last_error_source = source;
    render();
    assert.ok(!flatten(page.root).includes(message), source + ': ' + message);
  }
  for (const source of ['unknown', 'transport', undefined]) {
    leg.last_error_source = source;
    render();
    assert.ok(flatten(page.root).includes(message), String(source) + ': ' + message);
    assert.ok(flatten(page.root).includes(source === 'transport' ? 'Multipath transport' : 'Unattributed'));
  }
}
for (const message of ['i/o timeout', 'multipath hello rejected: invalid leg id', 'invalid multipath data mapping']) {
  Object.assign(leg, { last_error: message, last_error_source: 'unknown', last_error_harmless: false });
  render();
  assert.ok(flatten(page.root).includes(message));
}
for (const [message, hint] of [['multipath hello rejected: authentication failed (check psk on both endpoints)', 'pre-shared key'], ['multipath hello rejected: unsupported protocol version (both endpoints must use v14)', 'beta10']]) {
  Object.assign(leg, { last_error: message, last_error_source: 'unknown', last_error_harmless: false, error_count: number(leg.error_count) + 1 });
  render();
  assert.ok(flatten(page.root).includes(hint), hint);
}
// Schema 5 live values: local upload limits, remote download limits, per-leg in flight.
document.node.logical.local_sender = { unsent_limit_bytes: 1048576, history_limit_bytes: 8388608, opportunistic_reinjections: 3, tail_reinjections: 2, tail_reinjection_bytes: 131072 };
document.node.logical.remote_sender = { available: true, updated_at: new Date().toISOString(), unsent_limit_bytes: 2097152, history_limit_bytes: 16777216 };
document.node.memory = { tx_bytes: 1024, rx_bytes: 2048, reserved_bytes: 4096, cached_bytes: 0, active_senders: 1, active_receivers: 2, receive_share_bytes: 33554432 };
Object.assign(document.node.legs[0], { outstanding_bytes: 65536, pipeline_limit_bytes: 262144, feedback_frames_sent: 5, feedback_frames_received: 6 });
render();
assert.ok(rows('Unsent data: ceiling · live').some(value => value.includes('1.00 MiB') || value.includes('1 MiB')), JSON.stringify(rows('Unsent data: ceiling · live')));
assert.ok(rows('Fair shares')[0].includes('receivers 2'));
assert.ok(rows('Feedback frames').some(value => value.includes('TX 5 · RX 6')));
assert.ok(rows('Opportunistic / tail reinjection')[0].includes('Upload 3 · 2'));

const section = findNodes(page.root, node => node.tag === 'details')[0];
document.node.recovery = { enabled: true, tcp_path: 1, udp_path: 1, udp_preferred: 0, usable_mask: 2,
  failover_timeout_ms: 5000, failback_delay_ms: 30000,
  paths: [{ healthy: false, tcp_reply_age_ms: -1, udp_reply_age_ms: 6000, stable_ms: -1,
      healthy_total_ms: 3600000, unhealthy_total_ms: 400000, unavailable_count: 7, last_unavailable_age_ms: 65000,
      last_outage_ms: 65000, last_unavailable_cause: 'udp' },
    { healthy: true, tcp_reply_age_ms: 10, udp_reply_age_ms: 20, stable_ms: 35000,
      healthy_total_ms: 4000000, unhealthy_total_ms: 0, unavailable_count: 2, last_unavailable_age_ms: 90000,
      last_outage_ms: 4500, last_unavailable_cause: 'tcp_udp' }] };
document.node.legs[0].udp_cumulative = { rx_bytes: 1234 };
render();
assert.deepEqual(rows('Recovery paths'), ['TCP leg1 · UDP leg1']);
assert.deepEqual(rows('Shared recovery health'), ['Unavailable', 'Healthy']);
assert.deepEqual(rows('Times unavailable'), ['7 · unavailable for 01:05 (UDP reply missing)', '2 · last 01:30 ago, lasted 4.5 s (TCP and UDP replies missing)']);
assert.deepEqual(rows('Healthy / unhealthy time'), ['healthy 1:00:00 · unhealthy 06:40 · 90.0%', 'healthy 1:06:40 · unhealthy 00:00 · 100.0%']);
// A kernel without outage reporting leaves these rows empty, not zero.
for (const health of document.node.recovery.paths)
  for (const key of ['healthy_total_ms', 'unhealthy_total_ms', 'unavailable_count', 'last_unavailable_age_ms', 'last_outage_ms', 'last_unavailable_cause'])
    delete health[key];
render();
assert.deepEqual(rows('Times unavailable'), ['-', '-']);
assert.deepEqual(rows('Healthy / unhealthy time'), ['-', '-']);
assert.equal(rows('UDP traffic').length, 2, 'Historical UDP counters must survive path changes');
document.node.recovery.tcp_path = 0;
document.node.recovery.udp_preferred = 1;
render();
assert.deepEqual(rows('Recovery paths'), ['TCP leg0 · UDP leg1']);
delete document.node.recovery;

// The title follows attached connections, not historical activation or speed.
document.node.logical.state = 'traffic_saving';
document.node.logical.connections = 1;
document.node.legs[1].connections = 0;
render();
assert.ok(flatten(page.root).includes('Booster degraded'));
assert.ok(!flatten(page.root).includes('Traffic saving active'));
document.node.legs[1].connections = 1;
document.node.legs[1].current = { rx_bytes_per_second: 0, tx_bytes_per_second: 0 };
render();
assert.ok(flatten(page.root).includes('Traffic saving active'), 'An idle attached booster remains valid');
document.node.logical.connections = 0;
document.node.legs[1].connections = 0;
render();
assert.ok(!flatten(page.root).includes('Traffic saving active'));
assert.ok(flatten(page.root).includes('Idle'));
document.node.legs[0].udp_current = { rx_bytes_per_second: 10 };
render();
assert.ok(flatten(page.root).includes('Preferred only'));
document.node.logical.connections = 1;
document.node.legs[1].connections = 1;
document.generated_at = '2000-01-01T00:00:00Z';
render();
assert.ok(!flatten(page.root).includes('Traffic saving active'));
assert.ok(flatten(page.root).includes('Offline'));
document.generated_at = new Date().toISOString();
document.node.logical.state = 'failover';
render();
assert.ok(flatten(page.root).includes('Failover active'));

section.attrs.toggle({ currentTarget: { open: false } });
render();
assert.equal(findNodes(page.root, node => node.tag === 'details')[0].attrs.open, null);
render({ ...document, schema_version: 2 }, { incompatible_schemas: [2] });
assert.ok(JSON.stringify(page.root).includes('No multipath status data is available.'));
assert.ok(flatten(page.root).includes('Unsupported status schema: 2'));
console.log('PASS: schema 5 directions/live limits/counters/tooltips, rejection hints, unavailable/stale/historical states, folding, event dismissal, segment wrapping, 1s poll, old-schema notice');

// A sing-box without Multipath is pointed out; the fork's build is not.
const notices = () => findNodes(page.root, node => node.attrs?.class === 'mp-notice').map(flatten).join('\n');
page.render([{ nodes: [document] }, { version: '1.14.1' }]);
assert.ok(notices().includes('has no Multipath support'), notices());
page.render([{ nodes: [document] }, { version: '1.14.1-multipath-beta10' }]);
assert.ok(!notices().includes('has no Multipath support'), notices());
page.render([{ nodes: [document] }, {}]);
assert.ok(!notices().includes('has no Multipath support'), notices());
