// Captures real LuCI form definitions; no browser/UI submission is simulated.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = process.argv[2] || path.join(__dirname, '../htdocs/luci-static/resources/view/homeproxy/node.js');
const fields = new Map();
const sandbox = {
  _: text => text,
  L: { bind: () => () => {}, toArray: value => value == null ? [] : Array.isArray(value) ? value : String(value).split(/\s+/).filter(Boolean) },
  form: new Proxy({}, { get: (_, key) => key }),
  hp: { shadowsocks_encrypt_methods: [], tls_versions: [], tls_cipher_suites: [] },
  widgets: {}, uci: {}, view: {},
};
vm.createContext(sandbox);
vm.runInContext(`String.prototype.format = function(...args) { let i = 0; return this.replace(/%s/g, () => args[i++]); };`, sandbox);
const render = vm.runInContext(`(function(){ ${fs.readFileSync(source, 'utf8').replace('return view.extend({', 'return renderNodeSettings; return view.extend({')} })()`, sandbox);
render({ option(kind, key, title, description) {
  const field = { kind, key, title, description, enabled: '1', disabled: '0', dependencies: [],
    value() {}, depends(...args) { this.dependencies.push(args); } };
  fields.set(key, field);
  return field;
} }, ['homeproxy'], { with_quic: true }, null, 'custom');
assert.ok(![...fields.keys()].some(key => key.startsWith('multipath_bandwidth')));
assert.ok(!fields.has('_multipath_scheduler'));

// Protocol v16: three equal leg slots, each with an upload and a download mode.
for (const key of ['multipath_preferred', 'multipath_secondary', 'multipath_extra', 'multipath_saving', 'multipath_udp_outbound',
  'multipath_failover_enabled', 'multipath_preferred_auto', 'multipath_redundancy_includes_saving', 'multipath_udp_redundancy_mbps',
  '_multipath_beta10_migration', '_multipath_legacy_fields'])
  assert.ok(!fields.has(key), key);
assert.ok(![...fields.keys()].some(key => /^multipath_(upload|download)_/.test(key)));
for (let index = 1; index <= 3; index++) {
  const leg = fields.get('multipath_leg' + index);
  assert.equal(leg.rmempty, index === 3);
  for (const direction of ['upload', 'download']) {
    const mode = fields.get('multipath_leg' + index + '_' + direction);
    assert.ok(mode, index + direction);
    if (index === 3)
      assert.ok(mode.dependencies[0][0].multipath_leg3.test('node'));
  }
}
// The node list is rebuilt on each load; only the third leg offers "Not used".
sandbox.uci.sections = (config, type, callback) => [{ '.name': 'mp', type: 'multipath' }, { '.name': 'a', label: 'A' }, { '.name': 'b' }].forEach(callback);
const legNodes = { mp: { '.name': 'mp', type: 'multipath' }, a: { '.name': 'a' }, b: { '.name': 'b' }, c: { '.name': 'c' } };
sandbox.uci.get = (config, section, option) => option ? legNodes[section]?.[option] : legNodes[section];
for (let index = 1; index <= 3; index++) {
  const loaded = { option: 'multipath_leg' + index, keylist: ['stale'], vallist: ['stale'],
    value(key, title) { (this.keylist ||= []).push(key); (this.vallist ||= []).push(title); }, super: () => 'loaded' };
  assert.equal(fields.get('multipath_leg' + index).load.call(loaded, 'mp'), 'loaded');
  assert.deepEqual(loaded.keylist, index === 3 ? ['', 'a', 'b'] : ['a', 'b'], 'leg' + index);
}
const legForm = (values) => ({ option: 'multipath_leg2', section: { formvalue: (_, key) => values[key] } });
const legValidate = fields.get('multipath_leg2').validate;
assert.equal(legValidate.call(legForm({ multipath_leg1: 'a', multipath_leg3: 'c' }), 'test', 'b'), true);
assert.notEqual(legValidate.call(legForm({ multipath_leg1: 'a' }), 'test', 'a'), true);
assert.notEqual(legValidate.call(legForm({}), 'test', ''), true);
assert.equal(fields.get('multipath_leg3').validate.call({ option: 'multipath_leg3', section: { formvalue: () => '' } }, 'test', ''), true);
// A leg whose node was deleted stays selected, as a deleted node, and is invalid.
legNodes.mp.multipath_leg2 = 'gone';
const deleted = { option: 'multipath_leg2', value(key, title) { (this.keylist ||= []).push(key); (this.vallist ||= []).push(title); }, super: () => 'loaded' };
fields.get('multipath_leg2').load.call(deleted, 'mp');
assert.deepEqual(deleted.keylist, ['a', 'b', 'gone']);
assert.notEqual(legValidate.call(legForm({ multipath_leg1: 'a' }), 'test', 'gone'), true);
delete legNodes.mp.multipath_leg2;
const modeValidate = fields.get('multipath_leg1_upload').validate;
assert.equal(modeValidate.call({ section: { formvalue: (_, key) => ({ multipath_leg1: 'a', multipath_leg2: 'b', multipath_leg1_upload: 'small' })[key] } }, 'test'), true);
assert.notEqual(modeValidate.call({ section: { formvalue: (_, key) => ({ multipath_leg1: 'a', multipath_leg2: 'b', multipath_leg1_upload: 'small', multipath_leg2_upload: 'backup' })[key] } }, 'test'), true);
// A third leg that is not used does not carry flows.
assert.notEqual(modeValidate.call({ section: { formvalue: (_, key) => ({ multipath_leg1: 'a', multipath_leg2: 'b', multipath_leg1_upload: 'small', multipath_leg2_upload: 'backup' })[key] } }, 'test'), true);
assert.equal(fields.get('multipath_small_flow_mbps').datatype, 'and(uinteger,max(4294967295))');
assert.equal(fields.get('multipath_small_flow_mbps').placeholder, '24');
assert.equal(fields.get('multipath_bulk_fallback').default, '0');

// Settings that usually keep their defaults are behind a switch that is not saved,
// and keep their values while hidden.
const advanced = fields.get('_multipath_advanced');
assert.equal(advanced.cfgvalue(), '0');
assert.equal(typeof advanced.write, 'function');
for (const key of ['multipath_small_flow_datagrams', 'multipath_small_flow_fec', 'multipath_frame_size', 'multipath_tcp_fast_open', 'multipath_failover_timeout', 'multipath_failback_delay',
  'multipath_handshake_timeout', 'multipath_memory_limit', 'multipath_path_stall_timeout_min', 'multipath_queue_frames',
  'multipath_send_buffer_bytes', 'multipath_receive_window_bytes']) {
  const field = fields.get(key);
  assert.ok(field, key);
  assert.equal(field.retain, true, key);
  assert.equal(field.dependencies[0][0]._multipath_advanced, '1', key);
}
for (const key of ['multipath_server', 'multipath_server_port', 'multipath_psk', 'multipath_small_flow_mbps', 'multipath_bulk_fallback', 'multipath_leg1'])
  assert.ok(!fields.get(key).dependencies.some((args) => args[0]?._multipath_advanced), key);

for (const key of ['multipath_frame_size', 'multipath_memory_limit', 'multipath_send_buffer_bytes', 'multipath_receive_window_bytes']) {
  const valid = key === 'multipath_frame_size' ? ['0', '32KB', '1MB', '1024', '64 kb'] : ['0', '2MB', '256 MB', '2097152'];
  for (const value of [...valid, '']) assert.equal(fields.get(key).validate('test', value), true, key + ' ' + value);
  for (const value of ['2MiB', '256 MiB', '-1', '1.5MB']) assert.notEqual(fields.get(key).validate('test', value), true, key + ' ' + value);
}
// Sizes the kernel refuses: frames of 1 KiB to 1 MiB, ceilings from a frame
// to 512 MiB, at most 64 MiB of queued frames.
const sized = (key, values) => {
  const field = fields.get(key);
  return (value) => field.validate.call({ section: { formvalue: (_, option) => values[option] } }, 'test', value);
};
for (const value of ['512', '2MB', '1025k']) assert.notEqual(fields.get('multipath_frame_size').validate('test', value), true, value);
assert.equal(fields.get('multipath_memory_limit').validate('test', '2GB'), true);
for (const key of ['multipath_send_buffer_bytes', 'multipath_receive_window_bytes']) {
  const check = sized(key, { multipath_frame_size: '64KB' });
  for (const value of ['64KB', '512MB']) assert.equal(check(value), true, key + ' ' + value);
  for (const value of ['32KB', '1GB', '513MB']) assert.notEqual(check(value), true, key + ' ' + value);
}
const queue = sized('multipath_queue_frames', {});
assert.equal(queue('2048'), true);
assert.notEqual(queue('4096'), true);
assert.equal(sized('multipath_queue_frames', { multipath_frame_size: '16KB' })('4096'), true);
assert.notEqual(sized('multipath_queue_frames', { multipath_frame_size: '1MB' })('128'), true);
// Dial settings belong to the leg nodes; a multipath node does not show them.
for (const key of ['bind_interface', 'tcp_fast_open', 'tcp_multi_path', 'udp_fragment'])
  assert.ok(fields.get(key).dependencies.some(([dep]) => dep.type === 'multipath' && dep['!reverse']), key);
assert.equal(fields.get('multipath_psk').password, true);
assert.equal(fields.get('multipath_small_flow_datagrams').default, '0');
// Error correction is offered only with the datagrams it applies to, and defaults to on.
assert.equal(fields.get('multipath_small_flow_fec').default, '1');
assert.equal(fields.get('multipath_small_flow_fec').rmempty, false);
assert.equal(fields.get('multipath_small_flow_fec').dependencies.length, 1);
assert.equal(fields.get('multipath_small_flow_fec').dependencies[0][0].multipath_small_flow_datagrams, '1');
assert.equal(fields.get('multipath_tcp_fast_open').default, '1');
assert.equal(fields.get('multipath_tcp_fast_open').rmempty, false);
assert.equal(typeof fields.get('_multipath_leg_warning').cfgvalue, 'function');
const durations = {
  multipath_handshake_timeout: [['10s', '1', '60', '1000ms'], ['500ms', '61s', '2m', 'abc', '1.5s', '-1']],
  multipath_failover_timeout: [['5', '5s', '1s', '5m', '300s'], ['999ms', '301s', '6m']],
  multipath_failback_delay: [['30', '1s', '1h', '3600s'], ['0', '3601s', '2h']],
  multipath_path_stall_timeout_min: [['0', '100ms', '2s', '5m'], ['99ms', '6m', '1h']]
};
for (const [key, [valid, invalid]] of Object.entries(durations)) {
  const field = fields.get(key);
  for (const value of [...valid, '']) assert.equal(field.validate.call(field, 'test', value), true, key + ' ' + value);
  for (const value of invalid) assert.notEqual(field.validate.call(field, 'test', value), true, key + ' ' + value);
}
assert.equal(fields.get('multipath_queue_frames').placeholder, '256');
// Legs bound to the same interface cannot aggregate two lines.
const nodes = { mp: { multipath_leg1: 'a', multipath_leg2: 'b', multipath_leg3: 'c' }, a: { bind_interface: 'wan' }, b: { bind_interface: 'wan2' }, c: { bind_interface: 'wan' } };
sandbox.uci.get = (config, section, option) => nodes[section]?.[option];
assert.match(fields.get('_multipath_leg_warning').cfgvalue('mp'), /wan/);
nodes.c.bind_interface = 'wan3';
assert.equal(fields.get('_multipath_leg_warning').cfgvalue('mp'), 'None');

// Server inbound form accepts the same Go-style multipath handshake_timeout durations.
const serverSource = path.join(__dirname, '../htdocs/luci-static/resources/view/homeproxy/server.js');
const serverFields = new Map();
const serverSandbox = {
  _: text => text,
  E: () => ({}),
  L: { bind: () => () => {}, resolveDefault: () => Promise.resolve({}) },
  rpc: { declare: () => () => Promise.resolve({}) },
  poll: { add() {} },
  dom: { content() {} },
  ui: { createHandlerFn: () => () => {} },
  uci: {},
  widgets: {},
  hp: {
    renderBrandTitle: text => text,
    shadowsocks_encrypt_methods: [],
    shadowsocks_encrypt_length: {},
    tls_versions: [],
    tls_cipher_suites: [],
  },
  form: new Proxy({
    Value: { extend: (def) => def, prototype: { renderWidget: () => ({ classList: { add() {} }, querySelector: () => null, appendChild() {} }) } },
    Map: function() {
      return {
        section() {
          return {
            option(kind, key, title, description) {
              const field = { kind, key, title, description, enabled: '1', disabled: '0', dependencies: [],
                value() {}, depends(...args) { this.dependencies.push(args); },
                suboption() { return { value() {}, depends() {} }; } };
              serverFields.set(key, field);
              return field;
            },
          };
        },
        render: () => 'rendered',
      };
    },
  }, { get: (target, key) => key in target ? target[key] : key }),
  view: { extend: (def) => def },
};
vm.createContext(serverSandbox);
vm.runInContext(`String.prototype.format = function(...args) { let i = 0; return this.replace(/%s/g, () => args[i++]); };`, serverSandbox);
const serverCleaned = fs.readFileSync(serverSource, 'utf8').replace(/^'require [^']+';\s*$/gm, '');
const serverView = vm.runInContext(`(function(){ ${serverCleaned} })()`, serverSandbox);
serverView.render([{}, { with_quic: true }]);
const serverHandshake = serverFields.get('multipath_handshake_timeout');
assert.ok(serverHandshake, 'server multipath_handshake_timeout');
assert.equal(serverHandshake.placeholder, '10s');
for (const value of ['10s', '1', '60', '1000ms', '1m', ''])
  assert.equal(serverHandshake.validate.call(serverHandshake, 'mp_in', value), true, 'server handshake ' + value);
for (const value of ['500ms', '61s', '2m', 'abc', '1.5s', '-1', '0'])
  assert.notEqual(serverHandshake.validate.call(serverHandshake, 'mp_in', value), true, 'server handshake ' + value);

console.log('PASS: v16 equal legs with per-direction modes, small flow rate, bulk fallback, experimental small-flow datagrams and their error correction, optional third leg, no leg dial settings on the multipath node, advanced fold with retained values, client and server durations, byte sizes, psk, early write, leg interfaces');
