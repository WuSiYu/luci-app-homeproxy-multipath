// Run only in a disposable OpenWrt container: overwrites its test UCI config,
// /usr/bin/wget and /usr/share/ucode. For example:
//   podman run --rm -v $PWD:/src:Z docker.io/openwrt/rootfs:x86_64 \
//     ucode /src/.github/test-multipath-runtime.uc
import { readfile, writefile, mkdir, symlink, unlink, popen } from 'fs';
import { cursor } from 'uci';

function check(condition, message) {
	if (!condition) die(message);
}

// Modules the rootfs image lacks, and a bus for the scripts' RPC queries.
system('mkdir -p /usr/share/ucode /var/run/ubus && cp -r /src/.github/ucode-stubs/. /usr/share/ucode/');
system('(/sbin/ubusd &); sleep 1');

mkdir('/var/run');
mkdir('/var/run/homeproxy');
mkdir('/var/run/homeproxy/multipath-status');
const directory = '/var/run/homeproxy/multipath-status/';
writefile(directory + 'current.json', '{"schema_version":6,"node":{"tag":"test"}}');
writefile(directory + 'old.json', '{"schema_version":5,"node":{"tag":"old"}}');
writefile(directory + 'broken.json', '{broken');
writefile(directory + 'wrong.json', '{"schema_version":6,"node":false}');
writefile(directory + 'large.json', sprintf('%1100000s', 'x'));
symlink(directory + 'current.json', directory + 'link.json');
const methods = loadfile('/src/root/usr/share/rpcd/ucode/luci.homeproxy')()['luci.homeproxy'];
const result = methods.multipath_status.call();
check(length(result.nodes) === 1 && result.nodes[0].node.tag === 'test', 'RPC must accept only valid regular schema-6 files');
check(length(result.incompatible_schemas) === 1 && result.incompatible_schemas[0] === 5, 'RPC must report old schema');
for (let name in ['current', 'old', 'broken', 'wrong', 'large', 'link']) unlink(directory + name + '.json');
print('PASS: real ucode RPC: schema 6, old-schema diagnostic, malformed/oversized/symlink rejection\n');

/* Migration to protocol v16: equal legs with a mode per direction. */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
let migration = cursor();
function set_node(name, values) {
	migration.delete('homeproxy', name);
	migration.set('homeproxy', name, 'node');
	for (let key in values)
		migration.set('homeproxy', name, key, values[key]);
}
// beta12 example: upload not aggregated, download aggregated, leg0 saving downloads.
set_node('multipath_example', {
	label: 'Multipath (example)', type: 'multipath', multipath_preferred: 'multipath_leg0_example',
	multipath_secondary: 'multipath_leg1_example', multipath_udp_outbound: 'preferred', multipath_server: '10.66.67.1',
	multipath_server_port: '39000', multipath_upload_aggregation_enabled: '0', multipath_download_aggregation_enabled: '1',
	multipath_download_leg0_traffic_saving: '1', multipath_failover_enabled: '0', multipath_failover_timeout: '5',
	multipath_failback_delay: '30', multipath_download_activation_threshold_mbps: '120', multipath_frame_size: '64KB',
	multipath_download_queue_frames: '512', multipath_upload_receive_window_bytes: '64MB', multipath_queue_frames: 'legacy', tcp_fast_open: '1'
});
// v15 prototype: a third leg spared, with copies, redundancy and failover.
set_node('mine', {
	type: 'multipath', multipath_preferred: 'a', multipath_secondary: 'b', multipath_extra: [ 'c' ], multipath_saving: [ 'c' ],
	multipath_redundancy_includes_saving: '1', multipath_upload_redundancy_mbps: '8', multipath_download_redundancy_mbps: '16',
	multipath_failover_enabled: '1', multipath_failover_timeout: '7', multipath_preferred_auto: '1', multipath_udp_redundancy_mbps: '4'
});
// Every other leg spared without copies: leg0 keeps carrying all flows.
set_node('spared', {
	type: 'multipath', multipath_preferred: 'a', multipath_secondary: 'b', multipath_saving: [ 'b' ],
	multipath_download_leg0_traffic_saving: '1', multipath_upload_redundancy_mbps: '0', multipath_download_redundancy_mbps: '0'
});
migration.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/migrate_config.uc') === 0, 'Migration failed');
migration = cursor();
const get = (name, key) => migration.get('homeproxy', name, key);
check(get('multipath_example', 'multipath_leg1') === 'multipath_leg0_example' && get('multipath_example', 'multipath_leg2') === 'multipath_leg1_example', 'Example legs lost');
check(get('multipath_example', 'multipath_leg1_upload') == null && get('multipath_example', 'multipath_leg1_download') === 'small', 'leg0 traffic saving must become small downloads');
check(get('multipath_example', 'multipath_leg2_upload') === 'backup' && get('multipath_example', 'multipath_leg2_download') == null, 'Disabled upload aggregation must make leg2 an upload backup');
check(get('multipath_example', 'multipath_queue_frames') === '512' && get('multipath_example', 'multipath_receive_window_bytes') === '64MB', 'Ceilings must merge');
check(get('multipath_example', 'multipath_failover_timeout') == null && get('multipath_example', 'multipath_small_flow_mbps') == null, 'Defaults must stay unset');
check(get('multipath_example', 'multipath_tcp_fast_open') === '1' && get('multipath_example', 'tcp_fast_open') == null, 'Early-write flag not moved');
for (let key in [ 'multipath_preferred', 'multipath_secondary', 'multipath_udp_outbound', 'multipath_failover_enabled', 'multipath_upload_aggregation_enabled', 'multipath_download_activation_threshold_mbps' ])
	check(get('multipath_example', key) == null, 'Old option kept: ' + key);
check(get('mine', 'multipath_leg3') === 'c' && get('mine', 'multipath_leg3_upload') === 'small' && get('mine', 'multipath_leg3_download') === 'small', 'A spared leg with copies must carry small flows only');
check(get('mine', 'multipath_leg1_download') == null && get('mine', 'multipath_small_flow_mbps') === '16' && get('mine', 'multipath_failover_timeout') === '7', 'v15 settings lost');
for (let key in [ 'multipath_extra', 'multipath_saving', 'multipath_redundancy_includes_saving', 'multipath_preferred_auto', 'multipath_udp_redundancy_mbps', 'multipath_upload_redundancy_mbps' ])
	check(get('mine', key) == null, 'Old option kept: ' + key);
check(get('spared', 'multipath_leg2_upload') === 'backup' && get('spared', 'multipath_leg1_download') == null && get('spared', 'multipath_small_flow_mbps') === '0', 'Each direction must keep a leg carrying all flows');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/migrate_config.uc') === 0, 'Second migration failed');
migration = cursor();
check(get('multipath_example', 'multipath_leg1_download') === 'small' && get('mine', 'multipath_leg3') === 'c', 'Migration must be idempotent');
print('PASS: v16 migration: legs, modes from spared legs, leg0 saving and disabled aggregation, merged ceilings, small flow rate, idempotent\n');

/* Migration edge cases: what old configurations meant, odd or re-upgraded nodes */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
migration = cursor();
// nleg-dev: redundancy left empty was off, so a spared leg carried nothing.
set_node('quiet', { type: 'multipath', multipath_preferred: 'a', multipath_secondary: 'b', multipath_saving: [ 'b' ], multipath_redundancy_includes_saving: '1' });
// beta: aggregation on but none of its conditions kept uploads on leg0.
set_node('noact', { type: 'multipath', multipath_preferred: 'a', multipath_secondary: 'b', multipath_upload_aggregation_enabled: '1',
	multipath_upload_activation_on_queue: '0', multipath_download_aggregation_enabled: '1', multipath_download_activation_on_queue: '0',
	multipath_download_activation_threshold_mbps: '120' });
// per-direction ceilings merge to the larger.
set_node('ceil', { type: 'multipath', multipath_preferred: 'a', multipath_secondary: 'b',
	multipath_upload_send_buffer_bytes: '256MB', multipath_download_send_buffer_bytes: '64MB',
	multipath_upload_queue_frames: '1024', multipath_download_queue_frames: '64',
	multipath_upload_path_stall_timeout_min: '2s', multipath_download_path_stall_timeout_min: '500ms' });
// a leg listed twice, leftovers of an earlier migration, a bad rate
set_node('odd', { type: 'multipath', multipath_preferred: 'a', multipath_secondary: 'b', multipath_extra: [ 'b' ],
	multipath_leg3: 'z', multipath_leg3_upload: 'small', multipath_leg2_download: 'backup', multipath_download_redundancy_mbps: 'abc' });
// no preferred leg
set_node('second', { type: 'multipath', multipath_secondary: 'b', multipath_extra: [ 'c' ], multipath_failover_enabled: '1' });
migration.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/migrate_config.uc') === 0, 'Migration failed');
migration = cursor();
check(get('quiet', 'multipath_leg2_upload') === 'backup' && get('quiet', 'multipath_leg2_download') === 'backup' && get('quiet', 'multipath_small_flow_mbps') === '0', 'Empty nleg-dev redundancy must stay off');
check(get('noact', 'multipath_leg2_upload') === 'backup' && get('noact', 'multipath_leg2_download') == null, 'Aggregation without conditions must keep the direction on leg0');
check(get('ceil', 'multipath_send_buffer_bytes') === '256MB' && get('ceil', 'multipath_queue_frames') === '1024' && get('ceil', 'multipath_path_stall_timeout_min') === '2s', 'Ceilings must merge to the larger');
check(get('odd', 'multipath_leg2') === 'b' && get('odd', 'multipath_leg3') == null && get('odd', 'multipath_leg3_upload') == null && get('odd', 'multipath_leg2_download') == null, 'Duplicate or stale legs kept');
// an nleg-dev node (it has extra legs) whose rate cannot be read: off, as empty was
check(get('odd', 'multipath_small_flow_mbps') === '0', 'Bad redundancy rate migrated: ' + get('odd', 'multipath_small_flow_mbps'));
check(get('second', 'multipath_leg1') === 'b' && get('second', 'multipath_leg2') === 'c' && get('second', 'multipath_secondary') == null && get('second', 'multipath_failover_timeout') == null, 'Node without a preferred leg not migrated');
print('PASS: v16 migration edge cases: empty nleg-dev redundancy, aggregation without conditions, larger ceilings, duplicate and stale legs, no preferred leg\n');

writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
const uci = cursor();
uci.set('homeproxy', 'config', 'main_node', 'multipath_example');
uci.set('homeproxy', 'config', 'routing_mode', 'global');
// No external connections are opened; only generate and validate JSON.
uci.set('homeproxy', 'multipath_example', 'multipath_handshake_timeout', '15');
uci.set('homeproxy', 'multipath_example', 'multipath_frame_size', '64KB');
uci.set('homeproxy', 'multipath_example', 'multipath_memory_limit', '256MB');
uci.set('homeproxy', 'multipath_example', 'multipath_send_buffer_bytes', '64MB');
uci.set('homeproxy', 'multipath_example', 'multipath_receive_window_bytes', '128 MB');
uci.set('homeproxy', 'multipath_example', 'multipath_path_stall_timeout_min', '2');
uci.set('homeproxy', 'multipath_example', 'multipath_queue_frames', '512');
uci.commit('homeproxy');

function generate() {
 check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc') === 0, 'Generator failed');
 let config = json(readfile('/var/run/homeproxy/sing-box-c.json'));
 let mp = filter(config.outbounds, node => node.type === 'multipath')[0];
 check(mp != null, 'Missing multipath outbound');
 for (let key in [ 'outbounds', 'preferred', 'udp_outbound', 'saving_outbounds', 'upload', 'download', 'failover_enabled', 'udp_redundancy_mbps' ])
  check(!(key in mp), 'Replaced field must not be emitted: ' + key);
 for (let leg in mp.legs)
  check(length(filter(config.outbounds, node => node.tag === leg.outbound)) === 1, 'Missing child outbound ' + leg.outbound);
 return mp;
}

let mp = generate();
check(length(mp.legs) === 2 && mp.legs[0].outbound === 'cfg-multipath_leg0_example-out' && !('upload' in mp.legs[0]) && !('download' in mp.legs[1]), 'Default legs carry all flows');
check(mp.memory_limit === '256MB' && mp.frame_size === '64KB' && mp.send_buffer_bytes === '64MB' && mp.receive_window_bytes === '128 MB', 'Size strings lost');
check(mp.path_stall_timeout_min === '2s' && mp.handshake_timeout === '15s' && mp.queue_frames === 512, 'Advanced settings lost');
check(mp.psk === 'change-me-to-a-long-random-string', 'Pre-shared key lost');
check(!('tcp_fast_open' in mp) && !('small_flow_mbps' in mp) && !('bulk_fallback' in mp) && !('small_flow_datagrams' in mp) && !('small_flow_fec' in mp) && !('failover_timeout' in mp), 'Unset options must use the sing-box defaults');
writefile('/tmp/homeproxy-v16-default.json', readfile('/var/run/homeproxy/sing-box-c.json'));

uci.set('homeproxy', 'multipath_leg2_example', 'node');
uci.set('homeproxy', 'multipath_leg2_example', 'type', 'direct');
uci.set('homeproxy', 'multipath_leg2_example', 'bind_interface', 'wwan');
uci.set('homeproxy', 'multipath_example', 'multipath_leg3', 'multipath_leg2_example');
uci.set('homeproxy', 'multipath_example', 'multipath_leg3_upload', 'backup');
uci.set('homeproxy', 'multipath_example', 'multipath_leg3_download', 'backup');
uci.set('homeproxy', 'multipath_example', 'multipath_leg1_download', 'small');
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_mbps', '0');
uci.set('homeproxy', 'multipath_example', 'multipath_bulk_fallback', '1');
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_datagrams', '1');
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_fec', '1');
uci.set('homeproxy', 'multipath_example', 'multipath_tcp_fast_open', '0');
uci.set('homeproxy', 'multipath_example', 'multipath_failover_timeout', '7');
uci.set('homeproxy', 'multipath_example', 'multipath_failback_delay', '45');
uci.commit('homeproxy');
mp = generate();
check(length(mp.legs) === 3 && mp.legs[2].upload === 'backup' && mp.legs[2].download === 'backup' && mp.legs[0].download === 'small' && !('upload' in mp.legs[0]), 'Leg modes lost');
check(mp.small_flow_mbps === 0 && mp.bulk_fallback === true && mp.small_flow_datagrams === true && mp.small_flow_fec === true && mp.tcp_fast_open === false, 'Explicit zero or flags lost');
check(mp.failover_timeout === '7s' && mp.failback_delay === '45s', 'Health check durations lost');
writefile('/tmp/homeproxy-v16-modes.json', readfile('/var/run/homeproxy/sing-box-c.json'));
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_fec', '0');
uci.commit('homeproxy');
mp = generate();
check(mp.small_flow_datagrams === true && mp.small_flow_fec === false, 'Explicit disabling of small_flow_fec must emit false');
uci.delete('homeproxy', 'multipath_example', 'multipath_small_flow_fec');
uci.commit('homeproxy');
mp = generate();
check(mp.small_flow_datagrams === true && !('small_flow_fec' in mp), 'Omitted small_flow_fec lets kernel default FEC to true');
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_fec', '1');
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_datagrams', '0');
uci.commit('homeproxy');
mp = generate();
check(!('small_flow_datagrams' in mp) && !('small_flow_fec' in mp), 'Error correction kept while hidden must not apply without datagrams');
uci.set('homeproxy', 'multipath_example', 'multipath_small_flow_datagrams', '1');
uci.commit('homeproxy');
uci.set('homeproxy', 'multipath_example', 'multipath_leg2_download', 'small');
uci.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc 2>/dev/null') !== 0, 'A direction without a leg carrying all flows must fail');
uci.delete('homeproxy', 'multipath_example', 'multipath_leg2_download');
uci.set('homeproxy', 'multipath_example', 'multipath_leg3', 'multipath_leg0_example');
uci.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc 2>/dev/null') !== 0, 'A node used twice must fail');
for (let key in [ 'multipath_leg3', 'multipath_leg3_upload', 'multipath_leg3_download', 'multipath_leg1_download', 'multipath_small_flow_mbps', 'multipath_bulk_fallback' ])
	uci.delete('homeproxy', 'multipath_example', key);
uci.commit('homeproxy');
mp = generate();
check(length(mp.legs) === 2 && !('small_flow_mbps' in mp), 'Two-leg configuration must stay simple');
print('PASS: v16 generator: legs and modes, third leg, small flow rate, bulk fallback, early write, health durations, advanced sizes, validation\n');

/* Server multipath inbound */
uci.set('homeproxy', 'server', 'enabled', '1');
uci.set('homeproxy', 'mp_in', 'server');
uci.set('homeproxy', 'mp_in', 'enabled', '1');
uci.set('homeproxy', 'mp_in', 'type', 'multipath');
uci.set('homeproxy', 'mp_in', 'port', '39000');
uci.set('homeproxy', 'mp_in', 'multipath_psk', 'secret');
uci.set('homeproxy', 'mp_in', 'multipath_allowed_ips', ['198.51.100.0/24', '2001:db8::/32']);
uci.set('homeproxy', 'mp_in', 'multipath_memory_limit', '256MB');
uci.set('homeproxy', 'mp_in', 'multipath_handshake_timeout', '10');
uci.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_server.uc') === 0, 'Server generator failed');
let server = json(readfile('/var/run/homeproxy/sing-box-s.json'));
let inbound = filter(server.inbounds, node => node.type === 'multipath')[0];
check(inbound != null && inbound.listen_port === 39000 && inbound.psk === 'secret', 'Server multipath inbound missing');
check(length(inbound.allowed_ips) === 2 && inbound.memory_limit === '256MB' && inbound.handshake_timeout === '10s', 'Server multipath fields lost');
check(!('users' in inbound) && !('password' in inbound), 'Multipath inbound must not carry users');
uci.set('homeproxy', 'mp_in', 'multipath_handshake_timeout', '1500ms');
uci.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_server.uc') === 0, 'Server generator duration failed');
inbound = filter(json(readfile('/var/run/homeproxy/sing-box-s.json')).inbounds, node => node.type === 'multipath')[0];
check(inbound.handshake_timeout === '1500ms', 'Server multipath duration lost');
writefile('/tmp/homeproxy-v16-server.json', readfile('/var/run/homeproxy/sing-box-s.json'));
print('PASS: server multipath inbound with psk, allowed_ips, memory and handshake settings\n');

/* Certificate upload: PKCS#8 and SEC 1 keys, EC parameters, certificate chains */
function pem(label, lines) {
	return `-----BEGIN ${label}-----\n${join('\n', lines)}\n-----END ${label}-----\n`;
}
// Synthetic base64 bodies: the RPC checks PEM structure, not key material.
const body = ['TUlHSEFnRUFNQk1HQnlxR1NNNDlBZ0VHQ0NxR1NNNDlBd0VIQkcwd2F3SUJBUVFn', 'QUJDREVGR0g='];
function upload(name, content) {
	writefile('/tmp/homeproxy_certificate.tmp', content);
	return methods.certificate_write.call({ args: { filename: name } }).result;
}
for (let label in ['PRIVATE KEY', 'EC PRIVATE KEY', 'RSA PRIVATE KEY'])
	check(upload('server_privatekey', pem(label, body)) === true, 'Valid key rejected: ' + label);
check(upload('server_privatekey', pem('EC PARAMETERS', ['BggqhkjOPQMBBw==']) + pem('EC PRIVATE KEY', body)) === true, 'EC parameters before a key rejected');
check(upload('server_publickey', pem('CERTIFICATE', body) + '\r\n' + pem('CERTIFICATE', body)) === true, 'Certificate chain rejected');
check(readfile('/etc/homeproxy/certs/server_publickey.pem') === pem('CERTIFICATE', body) + '\n' + pem('CERTIFICATE', body), 'Certificate chain not stored');
for (let bad in [pem('ENCRYPTED PRIVATE KEY', body), pem('PRIVATE KEY', body) + pem('PRIVATE KEY', body), pem('EC PARAMETERS', ['BggqhkjOPQMBBw==']),
                 pem('PRIVATE KEY', ['not base64!']), '-----BEGIN PRIVATE KEY-----\n' + body[0] + '\n', 'text', chr(1) + pem('PRIVATE KEY', body)])
	check(upload('server_privatekey', bad) === false, 'Invalid key accepted: ' + bad);
check(upload('client_ca', pem('PRIVATE KEY', body)) === false && upload('client_ca', pem('CERTIFICATE', [])) === false, 'Invalid certificate accepted');
print('PASS: certificate upload accepts PKCS#8/SEC 1/PKCS#1 keys and chains, rejects encrypted, binary and malformed PEM\n');

/* Read-only role: no method or script that changes state */
const acl = json(readfile('/src/root/usr/share/rpcd/acl.d/luci-app-homeproxy.json'))['luci-app-homeproxy'];
const writes = ['acllist_write', 'certificate_write', 'log_clean', 'resources_update'];
for (let method in keys(methods)) {
	const readable = method in (acl.read.ubus?.['luci.homeproxy'] ?? []), writable = method in (acl.write.ubus?.['luci.homeproxy'] ?? []);
	check((method in writes) ? (writable && !readable) : (readable && !writable), 'Wrong ACL role for ' + method);
}
check(!('/etc/homeproxy/scripts/update_subscriptions.uc' in keys(acl.read.file)) && acl.write.file?.['/etc/homeproxy/scripts/update_subscriptions.uc']?.[0] === 'exec', 'Subscription update must need write access');
print('PASS: ACL grants state-changing RPC methods and subscription updates only to the write role\n');

/* Migration: a dangling default DNS server */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
migration = cursor();
migration.set('homeproxy', 'dns', 'default_server', 'local-dns');
migration.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/migrate_config.uc') === 0, 'Migration failed');
migration = cursor();
check(migration.get('homeproxy', 'dns', 'default_server') === 'default-dns', 'Dangling default DNS server kept');
migration.set('homeproxy', 'mydns', 'dns_server');
migration.set('homeproxy', 'dns', 'default_server', 'mydns');
migration.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/migrate_config.uc') === 0, 'Migration failed');
check(cursor().get('homeproxy', 'dns', 'default_server') === 'mydns', 'Existing DNS server replaced');
print('PASS: migration repairs a dangling default DNS server\n');

/* Custom routing: leg dial options do not depend on generation order */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
let routing = cursor();
routing.set('homeproxy', 'config', 'routing_mode', 'custom');
routing.set('homeproxy', 'routing', 'default_outbound', 'route_mp');
// The multipath node's routing node comes before those of its legs.
const routes = [['route_mp', 'multipath_example', null], ['route_leg0', 'multipath_leg0_example', 'pppoe-a'], ['route_leg1', 'multipath_leg1_example', 'pppoe-b']];
for (let route in routes) {
	routing.set('homeproxy', route[0], 'routing_node');
	routing.set('homeproxy', route[0], 'enabled', '1');
	routing.set('homeproxy', route[0], 'node', route[1]);
	if (route[2])
		routing.set('homeproxy', route[0], 'bind_interface', route[2]);
}
routing.commit('homeproxy');
function outbound(tag) {
	return filter(json(readfile('/var/run/homeproxy/sing-box-c.json')).outbounds, (node) => node.tag === tag)[0];
}
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc') === 0, 'Custom routing generation failed');
check(outbound('cfg-multipath_leg0_example-out').bind_interface === 'pppoe-a' && outbound('cfg-multipath_leg1_example-out').bind_interface === 'pppoe-b', 'Leg routing-node dial options lost');
writefile('/tmp/homeproxy-v16-custom.json', readfile('/var/run/homeproxy/sing-box-c.json'));

/* A leg whose node relays no UDP still carries TCP: UDP uses the other legs. */
routing.set('homeproxy', 'multipath_leg1_example', 'type', 'http');
routing.set('homeproxy', 'multipath_leg1_example', 'address', '192.0.2.1');
routing.set('homeproxy', 'multipath_leg1_example', 'port', '8080');
routing.commit('homeproxy');
const generate_quiet = 'ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc 2>/dev/null';
check(system(generate_quiet) === 0, 'A TCP-only leg must be accepted');
print('PASS: custom routing keeps leg dial options in any order; TCP-only legs are accepted\n');

/* Subscription refresh keeps local settings and applies new subscription fields */
function md5(str) {
	writefile('/tmp/.md5-input', str);
	const p = popen('md5sum /tmp/.md5-input');
	const out = p.read('all');
	p.close();
	return substr(out, 0, 32);
}
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
const subscription = cursor();
const url = 'http://subscription.invalid/nodes', label = 'hy2-sub', name = md5(label);
subscription.set('homeproxy', 'subscription', 'subscription_url', [url]);
subscription.set('homeproxy', 'subscription', 'update_via_proxy', '1');
subscription.set('homeproxy', 'subscription', 'filter_nodes', 'disabled');
subscription.set('homeproxy', name, 'node');
// tls_alpn came from an older version of the subscription; bind_interface
// and the Hysteria2 bandwidth were set locally.
const stored = { label, type: 'hysteria2', address: 'old.example.com', port: '443', password: 'pw', tls: '1', tls_sni: 'old.example.com',
                 tls_alpn: 'h3', grouphash: md5(url), bind_interface: 'pppoe-a', hysteria_up_mbps: '500', hysteria_down_mbps: '900' };
for (let option in stored)
	subscription.set('homeproxy', name, option, stored[option]);
subscription.commit('homeproxy');
writefile('/tmp/subscription.b64', b64enc('hysteria2://pw@new.example.com:8443?sni=new.example.com&obfs=salamander&obfs-password=x#' + label));
writefile('/usr/bin/wget', '#!/bin/sh\ncat /tmp/subscription.b64\n');
system('chmod 755 /usr/bin/wget');
// Answer the script's feature query as a sing-box with QUIC support.
system(`ucode -e "import { connect } from 'ubus'; import * as uloop from 'uloop'; uloop.init(); const c = connect(); c.publish('luci.homeproxy', { singbox_get_features: { call: () => ({ with_quic: true }) } }); uloop.run();" & sleep 1`);
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/update_subscriptions.uc') === 0, 'Subscription update failed');
const refreshed = cursor().get_all('homeproxy', name);
check(refreshed.address === 'new.example.com' && refreshed.port === '8443' && refreshed.tls_sni === 'new.example.com', 'Subscription fields not updated: ' + readfile('/var/run/homeproxy/homeproxy.log'));
check(refreshed.bind_interface === 'pppoe-a' && refreshed.hysteria_up_mbps === '500' && refreshed.hysteria_down_mbps === '900', 'Local settings lost');
check(refreshed.hysteria_obfs_type === 'salamander' && refreshed.hysteria_obfs_password === 'x', 'New subscription fields not added');
check(refreshed.tls_alpn == null, 'Removed subscription field kept');
print('PASS: subscription refresh updates and adds subscription fields, drops removed ones, keeps WAN binding and Hysteria2 bandwidth\n');

/* Server: Hysteria (v1) receive windows; the generator lost recv_window_client */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
const hy1 = cursor();
hy1.set('homeproxy', 'server', 'enabled', '1');
hy1.set('homeproxy', 'hy1_in', 'server');
const hy1_options = { enabled: '1', type: 'hysteria', port: '39001', hysteria_up_mbps: '100', hysteria_down_mbps: '100',
                      hysteria_recv_window_conn: '67108864', hysteria_recv_window_client: '15728640' };
for (let option in hy1_options)
	hy1.set('homeproxy', 'hy1_in', option, hy1_options[option]);
hy1.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_server.uc') === 0, 'Server generator failed');
const hy1_inbound = filter(json(readfile('/var/run/homeproxy/sing-box-s.json')).inbounds, (node) => node.type === 'hysteria')[0];
check(hy1_inbound.recv_window_conn === 67108864 && hy1_inbound.recv_window_client === 15728640, 'Hysteria receive windows lost');
print('PASS: Hysteria server receive windows reach the configuration\n');

/* Init script: a jailed client can write multipath status files */
const init = readfile('/src/root/etc/init.d/homeproxy');
check(index(init, 'mkdir -p "$RUN_DIR/multipath-status"') >= 0 && index(init, 'procd_add_jail_mount_rw "$RUN_DIR/multipath-status/"') >= 0, 'Status directory not prepared for ujail');
print('PASS: init script creates and mounts the multipath status directory for ujail\n');

/* Server allowed_ips: single addresses become single-host prefixes */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
const sources = cursor();
sources.set('homeproxy', 'server', 'enabled', '1');
sources.set('homeproxy', 'mp_src', 'server');
for (let option in { enabled: '1', type: 'multipath', port: '39002', multipath_psk: 'secret' })
	sources.set('homeproxy', 'mp_src', option, { enabled: '1', type: 'multipath', port: '39002', multipath_psk: 'secret' }[option]);
sources.set('homeproxy', 'mp_src', 'multipath_allowed_ips', ['192.0.2.1', '2001:db8::1', '198.51.100.0/24', '10.0.0.0/255.0.0.0', '172.16.0.0/255.255.240.0']);
sources.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_server.uc') === 0, 'Server generator failed');
const allowed = filter(json(readfile('/var/run/homeproxy/sing-box-s.json')).inbounds, (node) => node.type === 'multipath')[0].allowed_ips;
check(join(',', allowed) === '192.0.2.1/32,2001:db8::1/128,198.51.100.0/24,10.0.0.0/8,172.16.0.0/20', 'Allowed sources not normalized: ' + join(',', allowed));
writefile('/tmp/homeproxy-v16-allowed.json', readfile('/var/run/homeproxy/sing-box-s.json'));
print('PASS: server allowed_ips turns single addresses into /32 and /128 prefixes and dotted masks into lengths\n');
/* set as a single value (uci set, not add_list), the access list still applies */
const single = cursor();
single.set('homeproxy', 'mp_src', 'multipath_allowed_ips', '192.0.2.7');
single.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_server.uc') === 0, 'Server generator failed');
const allowedSingle = filter(json(readfile('/var/run/homeproxy/sing-box-s.json')).inbounds, (node) => node.type === 'multipath')[0].allowed_ips;
check(join(',', allowedSingle) === '192.0.2.7/32', 'Single allowed source dropped: ' + allowedSingle);
print('PASS: server allowed_ips given as a single value is kept\n');

/* Client durations saved with capitals or spaces are emitted as Go parses them;
 * SOCKS4 legs carry UDP only over TCP */
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
const client = cursor();
client.set('homeproxy', 'config', 'main_node', 'multipath_example');
client.set('homeproxy', 'config', 'routing_mode', 'global');
client.set('homeproxy', 'multipath_example', 'multipath_path_stall_timeout_min', '500 MS');
client.set('homeproxy', 'multipath_example', 'multipath_handshake_timeout', ' 15S ');
client.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc') === 0, 'Generator failed');
const generated = filter(json(readfile('/var/run/homeproxy/sing-box-c.json')).outbounds, (node) => node.type === 'multipath')[0];
check(generated.path_stall_timeout_min === '500ms' && generated.handshake_timeout === '15s', 'Durations not normalized');
writefile('/tmp/homeproxy-v16-durations.json', readfile('/var/run/homeproxy/sing-box-c.json'));
client.set('homeproxy', 'multipath_leg1_example', 'type', 'socks');
client.set('homeproxy', 'multipath_leg1_example', 'address', '192.0.2.10');
client.set('homeproxy', 'multipath_leg1_example', 'port', '1080');
client.set('homeproxy', 'multipath_leg1_example', 'socks_version', '4a');
client.commit('homeproxy');
check(system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/generate_client.uc') === 0, 'A SOCKS4a leg must be accepted for TCP');
print('PASS: stored durations normalized for Go; legs without UDP still carry TCP\n');
