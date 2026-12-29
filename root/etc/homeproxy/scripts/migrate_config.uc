#!/usr/bin/ucode
/*
 * SPDX-License-Identifier: GPL-2.0-only
 *
 * Copyright (C) 2025 ImmortalWrt.org
 */

'use strict';

import { cursor } from 'uci';
import { isEmpty, parseURL, validation } from 'homeproxy';

const uci = cursor();

const uciconfig = 'homeproxy';
uci.load(uciconfig);

const uciinfra = 'infra',
      ucimigration = 'migration',
      ucimain = 'config',
      ucinode = 'node',
      ucidns = 'dns',
      ucidnsserver = 'dns_server',
      ucidnsrule = 'dns_rule',
      ucirouting = 'routing',
      uciroutingnode = 'routing_node',
      uciroutingrule = 'routing_rule',
      uciserver = 'server';

/* chinadns-ng has been removed */
if (uci.get(uciconfig, uciinfra, 'china_dns_port'))
	uci.delete(uciconfig, uciinfra, 'china_dns_port');

/* chinadns server now only accepts single server */
const china_dns_server = uci.get(uciconfig, ucimain, 'china_dns_server');
if (type(china_dns_server) === 'array') {
	uci.set(uciconfig, ucimain, 'china_dns_server', china_dns_server[0]);
} else {
	if (china_dns_server === 'wan_114')
		uci.set(uciconfig, ucimain, 'china_dns_server', '114.114.114.114');
	else if (match(china_dns_server, /,/))
		uci.set(uciconfig, ucimain, 'china_dns_server', split(china_dns_server, ',')[0]);
}

/* github_token option has been moved to config section */
const github_token = uci.get(uciconfig, uciinfra, 'github_token');
if (github_token) {
	uci.set(uciconfig, ucimain, 'github_token', github_token);
	uci.delete(uciconfig, uciinfra, 'github_token')
}

/* ntp_server was introduced */
if (!uci.get(uciconfig, uciinfra, 'ntp_server'))
	uci.set(uciconfig, uciinfra, 'ntp_server', 'nil');

/* sniff_override was deprecated in sb 1.11 */
if (!isEmpty(uci.get(uciconfig, uciinfra, 'sniff_override')))
	uci.delete(uciconfig, uciinfra, 'sniff_override');
if (!isEmpty(uci.get(uciconfig, ucirouting, 'sniff_override')))
	uci.delete(uciconfig, ucirouting, 'sniff_override');

/* tun_gso was deprecated in sb 1.11 */
if (!isEmpty(uci.get(uciconfig, uciinfra, 'tun_gso')))
	uci.delete(uciconfig, uciinfra, 'tun_gso');

/* create migration section */
if (!uci.get(uciconfig, ucimigration))
	uci.set(uciconfig, ucimigration, uciconfig);

/* delete old crontab command */
const migration_crontab = uci.get(uciconfig, ucimigration, 'crontab');
if (!migration_crontab) {
	system('sed -i "/update_crond.sh/d" "/etc/crontabs/root" 2>"/dev/null"');
	uci.set(uciconfig, ucimigration, 'crontab', '1');
}

/* log_level was introduced */
if (isEmpty(uci.get(uciconfig, ucimain, 'log_level')))
	uci.set(uciconfig, ucimain, 'log_level', 'warn');

if (isEmpty(uci.get(uciconfig, uciserver, 'log_level')))
	uci.set(uciconfig, uciserver, 'log_level', 'warn');

/* empty value defaults to all ports now */
if (uci.get(uciconfig, ucimain, 'routing_port') === 'all')
	uci.delete(uciconfig, ucimain, 'routing_port');

/* experimental section was removed */
if (uci.get(uciconfig, 'experimental'))
	uci.delete(uciconfig, 'experimental');

/* block-dns was removed from built-in dns servers */
const default_dns_server = uci.get(uciconfig, ucidns, 'default_server');
if (default_dns_server === 'block-dns') {
	/* append a rule at last to block all DNS queries */
	uci.set(uciconfig, '_migration_dns_final_block', ucidnsrule);
	uci.set(uciconfig, '_migration_dns_final_block', 'label', 'migration_final_block_dns');
	uci.set(uciconfig, '_migration_dns_final_block', 'enabled', '1');
	uci.set(uciconfig, '_migration_dns_final_block', 'mode', 'default');
	uci.set(uciconfig, '_migration_dns_final_block', 'action', 'reject');
	uci.set(uciconfig, ucidns, 'default_server', 'default-dns');
} else if (!isEmpty(default_dns_server) && !(default_dns_server in ['default-dns', 'system-dns']) &&
           uci.get(uciconfig, default_dns_server) !== ucidnsserver) {
	/* the old default 'local-dns' names no DNS server */
	uci.set(uciconfig, ucidns, 'default_server', 'default-dns');
}

/* independent_cache was deprecated in sb 1.14 */
if (!isEmpty(uci.get(uciconfig, ucidns, 'independent_cache')))
	uci.delete(uciconfig, ucidns, 'independent_cache');

const dns_server_migration = {};
/* DNS servers options */
uci.foreach(uciconfig, ucidnsserver, (cfg) => {
	/* legacy format was deprecated in sb 1.12 */
	if (cfg.address) {
		const addr = parseURL((!match(cfg.address, /:\/\//) ? 'udp://' : '') + (validation('ip6addr', cfg.address) ? `[${cfg.address}]` : cfg.address));
		/* RCode was moved into DNS rules */
		if (addr.protocol === 'rcode') {
			dns_server_migration[cfg['.name']] = { action: 'predefined' };
			switch (addr.hostname) {
			case 'success':
				dns_server_migration[cfg['.name']].rcode = 'NOERROR';
				break;
			case 'format_error':
				dns_server_migration[cfg['.name']].rcode = 'FORMERR';
				break;
			case 'server_failure':
				dns_server_migration[cfg['.name']].rcode = 'SERVFAIL';
				break;
			case 'name_error':
				dns_server_migration[cfg['.name']].rcode = 'NXDOMAIN';
				break;
			case 'not_implemented':
				dns_server_migration[cfg['.name']].rcode = 'NOTIMP';
				break;
			case 'refused':
			default:
				dns_server_migration[cfg['.name']].rcode = 'REFUSED';
				break;
			}

			uci.delete(uciconfig, cfg['.name']);
			return;
		}
		uci.set(uciconfig, cfg['.name'], 'type', addr.protocol);
		uci.set(uciconfig, cfg['.name'], 'server', addr.hostname);
		uci.set(uciconfig, cfg['.name'], 'server_port', addr.port);
		uci.set(uciconfig, cfg['.name'], 'path', (addr.pathname !== '/') ? addr.pathname : null);
		uci.delete(uciconfig, cfg['.name'], 'address');
	}

	if (cfg.strategy) {
		if (cfg['.name'] === default_dns_server)
			uci.set(uciconfig, ucidns, 'default_strategy', cfg.strategy);
		dns_server_migration[cfg['.name']] = { strategy: cfg.strategy };
		uci.delete(uciconfig, cfg['.name'], 'strategy');
	}

	if (cfg.client_subnet) {
		if (cfg['.name'] === default_dns_server)
			uci.set(uciconfig, ucidns, 'client_subnet', cfg.client_subnet);

		if (isEmpty(dns_server_migration[cfg['.name']]))
			dns_server_migration[cfg['.name']] = {};
		dns_server_migration[cfg['.name']].client_subnet = cfg.client_subnet;
		uci.delete(uciconfig, cfg['.name'], 'client_subnet');
	}
});

/* DNS rules options */
uci.foreach(uciconfig, ucidnsrule, (cfg) => {
	/* outbound was removed in sb 1.12 */
	if (cfg.outbound) {
		uci.delete(uciconfig, cfg['.name']);
		if (!cfg.enabled)
			return;

		map(cfg.outbound, (outbound) => {
			switch (outbound) {
			case 'direct-out':
			case 'block-out':
				break;
			case 'any-out':
				uci.set(uciconfig, ucirouting, 'default_outbound_dns', cfg.server);
				break;
			default:
				uci.set(uciconfig, cfg.outbound, 'domain_resolver', cfg.server);
				break;
			}
		});

		return;
	}

	/* rule_set_ipcidr_match_source was renamed in sb 1.10 */
	if (cfg.rule_set_ipcidr_match_source === '1')
		uci.rename(uciconfig, cfg['.name'], 'rule_set_ipcidr_match_source', 'rule_set_ip_cidr_match_source');

	/* block-dns was moved into action in sb 1.11 */
	if (cfg.server === 'block-dns') {
		uci.set(uciconfig, cfg['.name'], 'action', 'reject');
		uci.delete(uciconfig, cfg['.name'], 'server');
	} else if (!cfg.action) {
		/* add missing 'action' field */
		uci.set(uciconfig, cfg['.name'], 'action', 'route');
	}

	/* strategy and client_subnet were moved into dns rules */
	if (dns_server_migration[cfg.server]) {
		if (dns_server_migration[cfg.server].strategy)
			uci.set(uciconfig, cfg['.name'], 'strategy', dns_server_migration[cfg.server].strategy);

		if (dns_server_migration[cfg.server].client_subnet)
			uci.set(uciconfig, cfg['.name'], 'client_subnet', dns_server_migration[cfg.server].client_subnet);

		if (dns_server_migration[cfg.server].rcode) {
			uci.set(uciconfig, cfg['.name'], 'action', 'predefined');
			uci.set(uciconfig, cfg['.name'], 'rcode', dns_server_migration[cfg.server].rcode);
			uci.delete(uciconfig, cfg['.name'], 'server');
		}
	}
});

/* nodes options */
uci.foreach(uciconfig, ucinode, (cfg) => {
	/* tls_ech_tls_disable_drs is useless and deprecated in sb 1.12 */
	if (!isEmpty(cfg.tls_ech_tls_disable_drs))
		uci.delete(uciconfig, cfg['.name'], 'tls_ech_tls_disable_drs');

	/* tls_ech_enable_pqss is useless and deprecated in sb 1.12 */
	if (!isEmpty(cfg.tls_ech_enable_pqss))
		uci.delete(uciconfig, cfg['.name'], 'tls_ech_enable_pqss');

	/* wireguard_gso was deprecated in sb 1.11 */
	if (!isEmpty(cfg.wireguard_gso))
		uci.delete(uciconfig, cfg['.name'], 'wireguard_gso');
});

/* DNS cache options changed in sb 1.14 */
if (!isEmpty(uci.get(uciconfig, ucidns, 'independent_cache')))
	uci.delete(uciconfig, ucidns, 'independent_cache');

const store_rdrc = uci.get(uciconfig, ucidns, 'cache_file_store_rdrc');
if (!isEmpty(store_rdrc) && isEmpty(uci.get(uciconfig, ucidns, 'cache_file_store_dns')))
	uci.set(uciconfig, ucidns, 'cache_file_store_dns', store_rdrc);
if (!isEmpty(store_rdrc))
	uci.delete(uciconfig, ucidns, 'cache_file_store_rdrc');
if (!isEmpty(uci.get(uciconfig, ucidns, 'cache_file_rdrc_timeout')))
	uci.delete(uciconfig, ucidns, 'cache_file_rdrc_timeout');

/* routing rules options */
uci.foreach(uciconfig, uciroutingrule, (cfg) => {
	/* rule_set_ipcidr_match_source was renamed in sb 1.10 */
	if (cfg.rule_set_ipcidr_match_source === '1')
		uci.rename(uciconfig, cfg['.name'], 'rule_set_ipcidr_match_source', 'rule_set_ip_cidr_match_source');

	/* block-out was moved into action in sb 1.11 */
	if (cfg.outbound === 'block-out') {
		uci.set(uciconfig, cfg['.name'], 'action', 'reject');
		uci.delete(uciconfig, cfg['.name'], 'outbound');
	} else if (!cfg.action) {
		/* add missing 'action' field */
		uci.set(uciconfig, cfg['.name'], 'action', 'route');
	}
});

/* multipath protocol v16: equal legs, each with a mode per direction, replace
 * the preferred / secondary / additional legs, spared legs, leg0 traffic
 * saving and the per-direction policies. The conversion keeps what each leg
 * carried as close as the new modes allow and runs once: it removes the old
 * options. */
function multipath_list(value) {
	return filter(type(value) === 'array' ? value : (isEmpty(value) ? [] : split(value, ' ')), (item) => !isEmpty(item));
}

/* A size as sing-box reads it (k, m, g... are powers of 1024), or a duration
 * (a bare number is seconds), in comparable units; null if neither. */
const multipath_units = { '': 1, k: 1024, m: 1048576, g: 1073741824, t: 1099511627776, p: 1125899906842624, e: 1152921504606846976 };
function multipath_magnitude(value) {
	value = lc(trim('' + value));
	let size = match(value, /^([0-9]+) *([kmgtpe]?)b?$/);
	if (size)
		return int(size[1]) * multipath_units[size[2]];
	let time = match(value, /^([0-9]+)(ms|s|m|h)$/);
	if (time)
		return int(time[1]) * { ms: 1, s: 1000, m: 60000, h: 3600000 }[time[2]];
	return null;
}

/* a whole number of an option, or null */
function multipath_number(value) {
	return (value != null && match(trim('' + value), /^[0-9]+$/)) ? int(value) : null;
}

/* the larger of the upload and download values, download first on a tie or
 * when one of them cannot be read */
function multipath_directional(cfg, key) {
	const download = cfg['multipath_download_' + key], upload = cfg['multipath_upload_' + key];
	if (isEmpty(download) || isEmpty(upload))
		return isEmpty(download) ? upload : download;
	const d = multipath_magnitude(download), u = multipath_magnitude(upload);
	return (d != null && u != null && u > d) ? upload : download;
}

/* options that only a node from before protocol v16 has */
const multipath_old_options = [ 'multipath_preferred', 'multipath_secondary', 'multipath_extra', 'multipath_saving',
	'multipath_redundancy_includes_saving', 'multipath_preferred_auto', 'multipath_udp_outbound',
	'multipath_failover_enabled', 'multipath_udp_redundancy_mbps',
	'multipath_aggregation_enabled', 'multipath_activation_on_queue', 'multipath_activation_threshold_mbps',
	'multipath_activation_after_bytes', 'multipath_activation_after_bytes_min_mbps', 'multipath_activation_window',
	'multipath_queue_frames', 'multipath_chunk_size', 'multipath_max_reorder_frames', 'multipath_max_reorder_bytes',
	'multipath_leg1_replay_bytes', 'multipath_leg1_replay_timeout', 'multipath_bandwidth_leg0_mbps', 'multipath_bandwidth_leg1_mbps' ];

uci.foreach(uciconfig, ucinode, (cfg) => {
	if (cfg.type !== 'multipath')
		return;
	const name = cfg['.name'];

	/* multipath early write has its own switch and defaults to enabled */
	if (!isEmpty(cfg.tcp_fast_open)) {
		if (isEmpty(cfg.multipath_tcp_fast_open))
			uci.set(uciconfig, name, 'multipath_tcp_fast_open', cfg.tcp_fast_open);
		uci.delete(uciconfig, name, 'tcp_fast_open');
	}

	/* a v16 node has multipath_queue_frames too, but none of the leg options */
	if (isEmpty(cfg.multipath_preferred) && isEmpty(cfg.multipath_secondary) && isEmpty(cfg.multipath_extra))
		return;

	let legs = [];
	for (let leg in [ cfg.multipath_preferred, cfg.multipath_secondary, ...multipath_list(cfg.multipath_extra) ])
		if (!isEmpty(leg) && !(leg in legs))
			push(legs, leg);
	if (length(legs) > 3)
		warn('HomeProxy: multipath node ' + name + ': legs after the third (' + join(', ', slice(legs, 3)) + ') are dropped.\n');
	const saving = multipath_list(cfg.multipath_saving);
	const copies = cfg.multipath_redundancy_includes_saving === '1';
	/* nleg-dev: redundancy left empty was off, like 0 */
	const nleg = !isEmpty(cfg.multipath_extra) || !isEmpty(cfg.multipath_saving) || !isEmpty(cfg.multipath_redundancy_includes_saving) ||
		!isEmpty(cfg.multipath_preferred_auto) || !isEmpty(cfg.multipath_udp_redundancy_mbps);
	const redundancy = (direction) => multipath_number(cfg['multipath_' + direction + '_redundancy_mbps']);
	let modes = {};
	for (let i = 0; i < length(legs) && i < 3; i++) {
		for (let direction in [ 'upload', 'download' ]) {
			const prefix = 'multipath_' + direction + '_';
			/* aggregation on, but none of its three conditions: the direction
			 * stayed on leg0, as with aggregation off */
			const aggregated = cfg[prefix + 'aggregation_enabled'] !== '0' &&
				!(cfg[prefix + 'activation_on_queue'] === '0' && !(multipath_number(cfg[prefix + 'activation_threshold_mbps']) > 0) &&
				  !(multipath_number(cfg[prefix + 'activation_after_bytes']) > 0));
			let mode = null;
			if (i > 0 && (legs[i] in saving))
				mode = (copies && redundancy(direction) > 0) ? 'small' : 'backup';
			else if (i > 0 && !aggregated)
				mode = 'backup';
			else if (i === 0 && cfg[prefix + 'leg0_traffic_saving'] === '1' && aggregated && cfg.multipath_preferred_auto !== '1')
				mode = 'small';
			modes[(i + 1) + '_' + direction] = mode;
		}
	}
	/* each direction keeps a leg carrying all flows */
	for (let direction in [ 'upload', 'download' ]) {
		let all = false;
		for (let i = 1; i <= length(legs) && i <= 3; i++)
			all = all || !modes[i + '_' + direction];
		if (!all)
			modes['1_' + direction] = null;
	}

	let ceilings = {};
	for (let key in [ 'queue_frames', 'send_buffer_bytes', 'receive_window_bytes', 'path_stall_timeout_min' ])
		ceilings[key] = multipath_directional(cfg, key);
	let small = null;
	const rates = filter([ redundancy('upload'), redundancy('download') ], (value) => value != null);
	if (length(rates))
		small = '' + max(...rates);
	else if (nleg)
		small = '0';
	const failover = cfg.multipath_failover_enabled === '1';

	for (let key in keys(cfg))
		if (match(key, /^multipath_(upload|download)_/) || match(key, /^multipath_leg[0-9]/) || key in multipath_old_options)
			uci.delete(uciconfig, name, key);
	/* without failover these were unused; failover is now always on */
	if (!failover) {
		uci.delete(uciconfig, name, 'multipath_failover_timeout');
		uci.delete(uciconfig, name, 'multipath_failback_delay');
	}

	for (let i = 0; i < length(legs) && i < 3; i++) {
		uci.set(uciconfig, name, 'multipath_leg' + (i + 1), legs[i]);
		for (let direction in [ 'upload', 'download' ])
			if (modes[(i + 1) + '_' + direction])
				uci.set(uciconfig, name, 'multipath_leg' + (i + 1) + '_' + direction, modes[(i + 1) + '_' + direction]);
	}
	for (let key in keys(ceilings))
		if (!isEmpty(ceilings[key]))
			uci.set(uciconfig, name, 'multipath_' + key, ceilings[key]);
	if (small != null && small !== '24')
		uci.set(uciconfig, name, 'multipath_small_flow_mbps', small);
});

/* server options */
/* auto_firewall was moved into server options */
const auto_firewall = uci.get(uciconfig, uciserver, 'auto_firewall');
if (!isEmpty(auto_firewall))
	uci.delete(uciconfig, uciserver, 'auto_firewall');

uci.foreach(uciconfig, uciserver, (cfg) => {
	/* auto_firewall was moved into server options */
	if (auto_firewall === '1')
		uci.set(uciconfig, cfg['.name'], 'firewall' , '1');

	/* sniff_override was deprecated in sb 1.11 */
	if (!isEmpty(cfg.sniff_override))
		uci.delete(uciconfig, cfg['.name'], 'sniff_override');

	/* domain_strategy is now pointless without sniff override */
	if (!isEmpty(cfg.domain_strategy))
		uci.delete(uciconfig, cfg['.name'], 'domain_strategy');
});

if (!isEmpty(uci.changes(uciconfig)))
	uci.commit(uciconfig);
