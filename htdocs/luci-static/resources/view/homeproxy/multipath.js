/*
 * SPDX-License-Identifier: GPL-2.0-only
 *
 * Copyright (C) 2026 HomeProxy contributors
 */

'use strict';
'require dom';
'require poll';
'require rpc';
'require view';

const callMultipathStatus = rpc.declare({
	object: 'luci.homeproxy',
	method: 'multipath_status',
	expect: { '': {} }
});

const callSingBoxFeatures = rpc.declare({
	object: 'luci.homeproxy',
	method: 'singbox_get_features',
	expect: { '': {} }
});

const sectionState = new Map();
const dismissedEventPrefix = 'homeproxy.multipath.dismissed-event.';

const css = `
.mp-page {
	--mp-border: #d7dce2;
	--mp-muted: #65707d;
	--mp-panel: #fff;
	--mp-soft: #f5f7f9;
	--mp-rx: #1683d8;
	--mp-tx: #d98618;
	--mp-good: #238636;
	--mp-warn: #a15c00;
	--mp-bad: #c93c37;
	--mp-idle: #68717d;
	color: #20252b;
}
.mp-toolbar {
	display: flex;
	align-items: end;
	justify-content: space-between;
	gap: 16px;
	margin: 12px 0 14px;
}
.mp-toolbar h2 {
	margin: 0 0 3px;
	font-size: 1.45rem;
	letter-spacing: 0;
}
.mp-toolbar-meta {
	color: var(--mp-muted);
	font-size: .82rem;
}
.mp-selector {
	display: flex;
	align-items: center;
	gap: 8px;
}
.mp-selector label {
	color: var(--mp-muted);
	font-size: .82rem;
}
.mp-selector select {
	min-width: 220px;
}
.mp-notice {
	border-left: 4px solid var(--mp-warn);
	background: #fff7e8;
	padding: 9px 12px;
	margin-bottom: 14px;
}
.mp-empty {
	border: 1px solid var(--mp-border);
	background: var(--mp-panel);
	padding: 28px;
	text-align: center;
	color: var(--mp-muted);
	border-radius: 6px;
}
.mp-topology {
	display: grid;
	grid-template-columns: minmax(310px, .92fr) minmax(132px, .28fr) minmax(440px, 1.28fr);
	grid-template-rows: minmax(300px, auto) minmax(300px, auto);
	gap: 16px 0;
	align-items: stretch;
}
.mp-panel {
	border: 1px solid var(--mp-border);
	background: var(--mp-panel);
	border-radius: 6px;
	box-shadow: 0 1px 2px rgba(0, 0, 0, .04);
	padding: 16px;
	min-width: 0;
}
.mp-aggregate {
	grid-column: 1;
	grid-row: 1 / 3;
}
.mp-leg0 {
	grid-column: 3;
	grid-row: 1;
}
.mp-leg1 {
	grid-column: 3;
	grid-row: 2;
}
.mp-panel-header {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 12px;
	padding-bottom: 12px;
	border-bottom: 1px solid var(--mp-border);
}
.mp-panel-header h3 {
	font-size: 1rem;
	line-height: 1.35;
	letter-spacing: 0;
	margin: 0;
	word-break: break-word;
}
.mp-panel-subtitle {
	color: var(--mp-muted);
	font-size: .78rem;
	margin-top: 3px;
	word-break: break-all;
}
.mp-state {
	flex: none;
	padding: 3px 7px;
	border: 1px solid currentColor;
	border-radius: 3px;
	font-size: .72rem;
	font-weight: 600;
	white-space: nowrap;
}
.mp-state-good { color: var(--mp-good); background: #effaf1; }
.mp-state-warn { color: var(--mp-warn); background: #fff7e8; }
.mp-state-bad { color: var(--mp-bad); background: #fff1f0; }
.mp-state-idle { color: var(--mp-idle); background: var(--mp-soft); }
.mp-metrics {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 1px;
	background: var(--mp-border);
	border: 1px solid var(--mp-border);
	margin: 14px 0;
}
.mp-metric {
	background: var(--mp-panel);
	padding: 10px;
	min-height: 58px;
}
.mp-metric-label {
	color: var(--mp-muted);
	font-size: .72rem;
	margin-bottom: 4px;
}
.mp-metric-value {
	font-size: 1.12rem;
	font-weight: 650;
	line-height: 1.2;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}
.mp-rx { color: var(--mp-rx); }
.mp-tx { color: var(--mp-tx); }
.mp-section {
	margin-top: 10px;
	min-width: 0;
}
.mp-section-title {
	font-size: .78rem;
	font-weight: 650;
	margin: 0;
	padding: 7px 2px;
	color: #363d45;
	cursor: pointer;
	user-select: none;
	border-bottom: 1px solid #edf0f2;
}
.mp-section-title::marker {
	color: var(--mp-muted);
}
.mp-section-title:hover {
	color: #111820;
}
.mp-section-title:focus-visible {
	outline: 2px solid var(--mp-rx);
	outline-offset: 2px;
}
.mp-section-content {
	min-width: 0;
}
.mp-traffic-row,
.mp-mode-row {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto auto;
	gap: 10px;
	align-items: center;
	padding: 7px 0;
	border-bottom: 1px solid #edf0f2;
	font-size: .8rem;
}
.mp-mode-row {
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 8px 14px;
}
.mp-mode-row > span {
	display: flex;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
}
.mp-traffic-row strong,
.mp-mode-row strong {
	font-variant-numeric: tabular-nums;
	text-align: right;
}
.mp-params {
	display: grid;
	grid-template-columns: minmax(125px, .8fr) minmax(0, 1.2fr);
	gap: 0 12px;
	margin: 0;
	font-size: .78rem;
}
.mp-params dt,
.mp-params dd {
	margin: 0;
	padding: 6px 0;
	border-bottom: 1px solid #edf0f2;
}
.mp-params dt { color: var(--mp-muted); }
.mp-params dd {
	text-align: right;
	font-variant-numeric: tabular-nums;
	word-break: break-word;
}
.mp-params-segment {
	white-space: nowrap;
	word-break: normal;
}
.mp-params-separator {
	white-space: normal;
}
.mp-meter {
	height: 6px;
	background: #e8ebef;
	overflow: hidden;
	margin-top: 8px;
}
.mp-meter > span {
	display: block;
	height: 100%;
	background: var(--mp-tx);
	transition: width .2s ease;
}
.mp-leg-event {
	border-left: 3px solid var(--mp-bad);
	background: #fff6f5;
	margin-top: 10px;
	padding: 9px 10px;
	font-size: .76rem;
	line-height: 1.45;
	word-break: break-word;
}
.mp-leg-event-transient {
	border-left-color: var(--mp-warn);
	background: #fff9ed;
}
.mp-event-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	font-weight: 650;
}
.mp-event-badge {
	flex: none;
	border: 1px solid currentColor;
	border-radius: 3px;
	padding: 1px 5px;
	font-size: .68rem;
	font-weight: 600;
}
.mp-event-actions {
	display: flex;
	align-items: center;
	gap: 6px;
}
.mp-event-close {
	width: 24px;
	height: 24px;
	padding: 0;
	border: 0;
	background: transparent;
	color: var(--mp-muted);
	font-size: 1.1rem;
	line-height: 1;
	cursor: pointer;
}
.mp-event-close:hover,
.mp-event-close:focus-visible {
	color: #20252b;
	background: rgba(0, 0, 0, .06);
}
.mp-leg-event-transient .mp-event-badge { color: var(--mp-warn); }
.mp-leg-event-fault .mp-event-badge { color: var(--mp-bad); }
.mp-event-message {
	font-family: monospace;
	margin: 7px 0;
}
.mp-event-grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 3px 14px;
	color: var(--mp-muted);
}
.mp-event-grid span {
	min-width: 0;
	word-break: break-word;
}
.mp-event-grid strong {
	color: #363d45;
	font-weight: 600;
}
.mp-event-hint {
	margin-top: 7px;
	color: #4d5864;
}
.mp-connector {
	display: flex;
	flex-direction: column;
	justify-content: center;
	gap: 8px;
	padding: 0 9px;
	min-width: 0;
}
.mp-link0 { grid-column: 2; grid-row: 1; }
.mp-link1 { grid-column: 2; grid-row: 2; }
.mp-link-label {
	display: flex;
	justify-content: space-between;
	gap: 7px;
	font-size: .7rem;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}
.mp-link-lane {
	position: relative;
	width: calc(100% - 16px);
	margin: 0 8px;
	height: var(--lane-size, 2px);
	min-height: 2px;
	background: currentColor;
	opacity: var(--lane-opacity, .3);
	transition: height .2s ease, opacity .2s ease;
}
.mp-link-tx { color: var(--mp-tx); }
.mp-link-rx { color: var(--mp-rx); }
.mp-link-tx::after,
.mp-link-rx::before {
	content: '';
	position: absolute;
	top: 50%;
	transform: translateY(-50%);
	width: 8px;
	height: 12px;
	background: currentColor;
}
.mp-link-tx::after {
	right: -8px;
	clip-path: polygon(0 0, 100% 50%, 0 100%);
}
.mp-link-rx::before {
	left: -8px;
	clip-path: polygon(100% 0, 0 50%, 100% 100%);
}
.mp-table-wrap {
	overflow-x: auto;
	margin-top: 6px;
}
.mp-flow-table {
	width: 100%;
	min-width: 640px;
	border-collapse: collapse;
	table-layout: fixed;
	font-size: .74rem;
}
.mp-flow-table th,
.mp-flow-table td {
	padding: 6px 7px;
	border-bottom: 1px solid #e9edf0;
	text-align: right;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}
.mp-flow-table th {
	color: var(--mp-muted);
	font-weight: 600;
	background: var(--mp-soft);
}
.mp-flow-table th:first-child,
.mp-flow-table td:first-child {
	width: 34%;
	text-align: left;
	overflow: hidden;
	text-overflow: ellipsis;
}
.mp-flow-table th:nth-child(2),
.mp-flow-table td:nth-child(2) { width: 12%; }
.mp-flow-empty {
	color: var(--mp-muted);
	text-align: center !important;
	padding: 16px !important;
}
@media (max-width: 1050px) {
	.mp-topology {
		grid-template-columns: minmax(280px, .9fr) 105px minmax(390px, 1.1fr);
	}
	.mp-link-label { flex-direction: column; gap: 2px; }
}
@media (max-width: 820px) {
	.mp-toolbar { align-items: stretch; flex-direction: column; }
	.mp-selector { align-items: stretch; flex-direction: column; }
	.mp-selector select { width: 100%; min-width: 0; }
	.mp-topology { display: flex; flex-direction: column; gap: 12px; }
	.mp-connector { min-height: 58px; padding: 0 16px; }
	.mp-link-label { flex-direction: row; }
	.mp-panel { padding: 13px; }
	.mp-flow-table { min-width: 0; font-size: .7rem; }
	.mp-flow-table th:nth-child(2), .mp-flow-table td:nth-child(2),
	.mp-flow-table th:nth-child(3), .mp-flow-table td:nth-child(3),
	.mp-flow-table th:nth-child(6), .mp-flow-table td:nth-child(6) { display: none; }
	.mp-flow-table th:first-child, .mp-flow-table td:first-child { width: 42%; }
	.mp-flow-table th:nth-child(4), .mp-flow-table td:nth-child(4),
	.mp-flow-table th:nth-child(5), .mp-flow-table td:nth-child(5) { width: 29%; }
	.mp-event-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-color-scheme: dark) {
	.mp-page {
		--mp-border: #46505b;
		--mp-muted: #aab2bd;
		--mp-panel: #242a30;
		--mp-soft: #30373f;
		color: #edf1f5;
	}
	.mp-panel { box-shadow: none; }
	.mp-section-title { color: #e0e5ea; border-color: #3b434c; }
	.mp-section-title:hover { color: #fff; }
	.mp-traffic-row, .mp-mode-row, .mp-params dt, .mp-params dd, .mp-flow-table th, .mp-flow-table td { border-color: #3b434c; }
	.mp-state-good { background: #17351f; }
	.mp-state-warn, .mp-notice { background: #3b2d15; }
	.mp-state-bad { background: #3c2020; }
	.mp-meter { background: #404851; }
	.mp-leg-event-transient { background: #3b2d15; }
	.mp-leg-event-fault { background: #3c2020; }
	.mp-event-grid strong, .mp-event-hint { color: #e0e5ea; }
}`;

function number(value) {
	value = Number(value);
	return Number.isFinite(value) ? value : 0;
}

function formatBytes(value) {
	value = Math.max(0, number(value));
	const units = [ 'B', 'KiB', 'MiB', 'GiB', 'TiB' ];
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	const digits = value >= 100 || unit === 0 ? 0 : (value >= 10 ? 1 : 2);
	return value.toFixed(digits) + ' ' + units[unit];
}

function formatRate(value) {
	return formatBytes(value) + '/s';
}

function formatRemote(sender, value, stale) {
	if (!sender?.available)
		return _('Unavailable');
	if (stale || sender.stale)
		return _('%s (stale)').format(value);
	return value;
}

function recoveryOutageCause(cause) {
	switch (cause) {
	case 'tcp':
		return _('TCP reply missing');
	case 'udp':
		return _('UDP reply missing');
	case 'tcp_udp':
		return _('TCP and UDP replies missing');
	default:
		return '-';
	}
}

function recoveryOutages(health) {
	if (health.unavailable_count == null)
		return '-';
	const count = number(health.unavailable_count);
	if (!count || number(health.last_unavailable_age_ms) < 0)
		return String(count);
	const cause = recoveryOutageCause(health.last_unavailable_cause);
	if (!health.healthy)
		return _('%d · unavailable for %s (%s)').format(count, formatAge(number(health.last_outage_ms) / 1000), cause);
	return _('%d · last %s ago, lasted %s (%s)').format(count, formatAge(number(health.last_unavailable_age_ms) / 1000),
		formatDuration(health.last_outage_ms), cause);
}

function recoveryHealthTotals(health) {
	if (health.healthy_total_ms == null)
		return '-';
	const healthy = number(health.healthy_total_ms), unhealthy = number(health.unhealthy_total_ms);
	return '%s · %s · %s'.format(_('healthy %s').format(formatAge(healthy / 1000)), _('unhealthy %s').format(formatAge(unhealthy / 1000)),
		formatPercent(healthy, healthy + unhealthy));
}

function formatAge(seconds) {
	seconds = Math.max(0, Math.floor(number(seconds)));
	const hours = Math.floor(seconds / 3600),
	      minutes = Math.floor((seconds % 3600) / 60),
	      rest = seconds % 60;
	return hours ? '%d:%02d:%02d'.format(hours, minutes, rest) : '%02d:%02d'.format(minutes, rest);
}

function formatDuration(milliseconds) {
	milliseconds = number(milliseconds);
	if (milliseconds >= 1000)
		return (milliseconds / 1000).toFixed(milliseconds % 1000 ? 1 : 0) + ' s';
	return milliseconds + ' ms';
}

function formatLatency(milliseconds) {
	milliseconds = number(milliseconds);
	if (milliseconds <= 0)
		return '-';
	return (milliseconds < 10 ? milliseconds.toFixed(1) : milliseconds.toFixed(0)) + ' ms';
}

function formatPercent(numerator, denominator) {
	numerator = number(numerator);
	denominator = number(denominator);
	return denominator > 0 ? (numerator * 100 / denominator).toFixed(1) + '%' : '-';
}

function formatTime(value) {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

function legEventCategory(category, message) {
	if (category)
		return category;
	message = String(message || '').toLowerCase();
	if (message === 'eof' || message.indexOf('closed') >= 0)
		return 'peer_closed';
	if (message.indexOf('multipath hello rejected') >= 0)
		return 'hello_rejected';
	if (message.indexOf('replay') >= 0 && message.indexOf('timeout') >= 0)
		return 'replay_timeout';
	if (message.indexOf('timeout') >= 0)
		return 'timeout';
	return 'transport_error';
}

function legEventCategoryLabel(category) {
	const categories = {
		peer_closed: _('Peer closed'),
		hello_rejected: _('Hello rejected'),
		replay_timeout: _('Replay timeout'),
		timeout: _('Timeout'),
		transport_error: _('Transport error')
	};
	return categories[category] || category || _('Unknown');
}

function legEventStageLabel(stage) {
	const stages = {
		secondary_dial: _('Secondary dial'),
		secondary_handshake: _('Secondary handshake'),
		secondary_attach: _('Secondary attach'),
		handshake_response: _('Primary handshake response'),
		read_data: _('Data read'),
		write_data: _('Data write'),
		write_control: _('Control write'),
		replay_timeout: _('Replay watchdog')
	};
	return stages[stage] || stage || _('Unknown');
}

function legEventHint(category, message) {
	message = String(message || '').toLowerCase();
	if (category === 'peer_closed')
		return _('The peer closed this leg. This commonly appears when a short connection ends; investigate the underlying outbound only if the count rises while active traffic stalls.');
	if (category === 'hello_rejected' && message.indexOf('session no longer exists') >= 0)
		return _('A leg reached the server after the session had already closed. This is expected for some short connections because the second leg is established asynchronously.');
	if (category === 'hello_rejected' && message.indexOf('authentication failed') >= 0)
		return _('The server rejected the pre-shared key. Configure the same key on this node and on the server inbound, and check that both clocks are within two minutes.');
	if (category === 'hello_rejected' && message.indexOf('protocol version') >= 0)
		return _('The two endpoints run different multipath protocol versions. Upgrade sing-box on both the client and the server to beta10.');
	if (category === 'hello_rejected' && message.indexOf('parameters mismatch') >= 0)
		return _('The server holds this session with different parameters. This can follow a configuration change while connections were open; new connections use the new parameters.');
	if (category === 'hello_rejected' && message.indexOf('unspecified by server') >= 0)
		return _('The server rejected this leg but did not provide a reason. Upgrade the server binary to obtain a detailed rejection reason.');
	if (category === 'hello_rejected')
		return _('The server rejected this leg during the multipath handshake. The message above contains the server-provided reason when available.');
	if (category === 'replay_timeout')
		return _('Path delivery stalled. The sender can reinject missing byte ranges on another available path; a timing stall alone does not close the leg.');
	if (category === 'timeout')
		return _('A dial or handshake operation timed out. The leg is redialed with backoff while the session continues on the other leg.');
	return _('The leg failed during transport I/O. Use the stage and destination below to identify the affected operation.');
}

function legEventIsHarmless(leg, category) {
	// Use explicit provenance, never infer an endpoint failure from EOF/reset.
	if (leg.last_error_source === 'local_endpoint' || leg.last_error_source === 'remote_endpoint')
		return true;
	if (Object.prototype.hasOwnProperty.call(leg, 'last_error_harmless'))
		return !!leg.last_error_harmless;
	const message = String(leg.last_error || '').toLowerCase();
	return message === 'eof' || (category === 'hello_rejected' &&
		(message.indexOf('session no longer exists') >= 0 || message.indexOf('leg already attached') >= 0));
}

// The recording time identifies an event. The count is left out: harmless
// events still advance it while the visible event stays, and must not
// bring back an event the user dismissed.
function legEventSignature(leg) {
	return [ leg.last_error_at || '', leg.last_error_stage || '', leg.last_error_source || '', leg.last_error || '' ].join('|');
}

function legEventSourceLabel(source) {
	const sources = {
		transport: _('Multipath transport'),
		shutdown: _('Service shutdown'),
		local_endpoint: _('Local application endpoint'),
		remote_endpoint: _('Remote application endpoint')
	};
	return sources[source] || _('Unattributed');
}

function legEventStorageKey(nodeTag, leg) {
	return dismissedEventPrefix + encodeURIComponent(String(nodeTag || '-') + ':' + String(leg.id) + ':' + String(leg.tag || '-'));
}

function dismissedLegEvent(nodeTag, leg) {
	try {
		return window.localStorage.getItem(legEventStorageKey(nodeTag, leg));
	} catch (error) {
		return null;
	}
}

function dismissLegEvent(nodeTag, leg) {
	try {
		window.localStorage.setItem(legEventStorageKey(nodeTag, leg), legEventSignature(leg));
	} catch (error) {
		/* Storage can be unavailable in private browsing; the current element is still removed. */
	}
}

function renderLegEvent(nodeTag, leg) {
	if (!leg.last_error)
		return '';
	const category = legEventCategory(leg.last_error_category, leg.last_error);
	if (legEventIsHarmless(leg, category))
		return '';
	if (dismissedLegEvent(nodeTag, leg) === legEventSignature(leg))
		return '';
	const hasTransientFlag = Object.prototype.hasOwnProperty.call(leg, 'last_error_transient'),
	      transient = hasTransientFlag ? !!leg.last_error_transient :
		      (category === 'peer_closed' || category === 'replay_timeout' || category === 'timeout'),
	      details = [
			[ _('Category'), legEventCategoryLabel(category) ],
			[ _('Source'), legEventSourceLabel(leg.last_error_source) ],
			[ _('Stage'), legEventStageLabel(leg.last_error_stage) ],
			[ _('Destination'), leg.last_error_destination || '-' ],
			[ _('Session'), leg.last_error_session_id ? '#' + leg.last_error_session_id : '-' ],
			[ _('Attempt'), number(leg.last_error_attempt) ? String(number(leg.last_error_attempt)) : '-' ],
			[ _('Occurrences'), number(leg.error_count) ? String(number(leg.error_count)) : '-' ],
			[ _('Recorded at'), leg.last_error_at ? formatTime(leg.last_error_at) : '-' ]
	      ],
	      grid = [];
	details.forEach((detail) => grid.push(E('span', {}, [ detail[0] + ': ', E('strong', {}, [ detail[1] ]) ])));
	return E('div', { 'class': 'mp-leg-event mp-leg-event-' + (transient ? 'transient' : 'fault') }, [
		E('div', { 'class': 'mp-event-header' }, [
			E('span', {}, [ _('Last recorded leg event') ]),
			E('div', { 'class': 'mp-event-actions' }, [
				E('span', { 'class': 'mp-event-badge' }, [ transient ? _('Transient') : _('Fault') ]),
				E('button', {
					'class': 'mp-event-close',
					'type': 'button',
					'title': _('Dismiss until a new event occurs'),
					'aria-label': _('Dismiss until a new event occurs'),
					'click': (event) => {
						dismissLegEvent(nodeTag, leg);
						const element = event.currentTarget.closest('.mp-leg-event');
						if (element)
							element.remove();
					}
				}, [ '×' ])
			])
		]),
		E('div', { 'class': 'mp-event-message' }, [ leg.last_error ]),
		E('div', { 'class': 'mp-event-grid' }, grid),
		E('div', { 'class': 'mp-event-hint' }, [ legEventHint(category, leg.last_error) ]),
		E('div', { 'class': 'mp-event-hint' }, [ _('Confirmed application-endpoint closures are hidden. Unattributed events remain visible; the destination identifies the affected flow, not the cause. Occurrences includes hidden events.') ])
	]);
}

function displayTag(tag) {
	return String(tag || '').replace(/^cfg-/, '').replace(/-out$/, '') || '-';
}

function stateInfo(state) {
	const states = {
		aggregating: [ _('Aggregating'), 'good' ],
		traffic_saving: [ _('Traffic saving active'), 'good' ],
		leg0_fallback: [ _('leg0 recovery fallback'), 'warn' ],
		carrying: [ _('Carrying traffic'), 'good' ],
		preferred_only: [ _('Preferred only'), 'idle' ],
		failover: [ _('Failover active'), 'warn' ],
		unavailable: [ _('Unavailable'), 'bad' ],
		standby: [ _('Standby'), 'idle' ],
		connecting: [ _('Connecting'), 'warn' ],
		retrying: [ _('Retrying'), 'warn' ],
		booster_degraded: [ _('Booster degraded'), 'bad' ],
		offline: [ _('Offline'), 'bad' ],
		idle: [ _('Idle'), 'idle' ]
	};
	return states[state] || [ state || _('Unknown'), 'idle' ];
}

function renderState(state, stale) {
	const info = stale ? stateInfo('offline') : stateInfo(state);
	return E('span', { 'class': 'mp-state mp-state-' + info[1] }, [ info[0] ]);
}

function renderMetric(label, value, className) {
	return E('div', { 'class': 'mp-metric' }, [
		E('div', { 'class': 'mp-metric-label' }, [ label ]),
		E('div', { 'class': 'mp-metric-value ' + (className || '') }, [ value ])
	]);
}

function renderParameterValue(value) {
	const text = String(value);
	const segments = text.split(' · ');
	if (segments.length === 1)
		return text;

	const children = [];
	segments.forEach((segment, index) => {
		if (index)
			children.push(E('span', { 'class': 'mp-params-separator' }, [ ' · ' ]));
		children.push(E('span', { 'class': 'mp-params-segment' }, [ segment ]));
	});
	return E('span', {}, children);
}

function renderParameters(entries) {
	const children = [];
	entries.forEach((entry) => {
		children.push(E('dt', entry[2] ? { 'title': entry[2] } : {}, [ entry[0] ]));
		children.push(E('dd', {}, [ renderParameterValue(entry[1]) ]));
	});
	return E('dl', { 'class': 'mp-params' }, children);
}

function renderCollapsible(key, title, content) {
	const open = sectionState.has(key) ? sectionState.get(key) : true;
	return E('details', {
		'class': 'mp-section',
		'open': open ? '' : null,
		'toggle': (event) => sectionState.set(key, event.currentTarget.open)
	}, [
		E('summary', { 'class': 'mp-section-title' }, [ title ]),
		E('div', { 'class': 'mp-section-content' }, content)
	]);
}

function activationDescription(activation) {
	if (!activation)
		return '-';
	const reasons = {
		bytes: _('Transferred bytes'),
		throughput: _('Throughput'),
		leg0_queue: _('Preferred queue')
	};
	let description = reasons[activation.reason] || activation.reason;
	if (activation.reason === 'throughput')
		description += ' · ' + (number(activation.rate_bytes_per_second) * 8 / 1000000).toFixed(1) + ' Mbps';
	else if (activation.reason === 'bytes')
		description += ' · ' + formatBytes(activation.current_bytes);
	else if (activation.reason === 'leg0_queue')
		description += ' · ' + formatBytes(activation.backlog_bytes);
	return description;
}


function directionModes(states) {
	const labels = { leg0: _('leg0'), aggregate: _('Aggregate'), leg1: _('leg1 only'), leg0_fallback: _('leg0 fallback'), failover: _('Failover'), unknown: _('Unknown') };
	return Object.entries(states || {}).filter(([key, count]) => count > 0)
		.map(([key, count]) => (labels[key] || labels.unknown) + ' ' + count).join(' · ') || _('No active connections');
}

function renderDirectionPolicy(node, direction, remote, stale) {
	const p = node.parameters?.[direction] || {}, upload = direction === 'upload',
	      logical = node.logical || {},
	      sender = upload ? (logical.local_sender || {}) : (logical.remote_sender || {});
	const ceiling = (requested, effective) => number(requested) ? formatBytes(requested) :
		_('Automatic') + (effective == null ? '' : ' (%s)'.format(formatBytes(effective)));
	const live = (value) => {
		const text = number(value) ? formatBytes(value) : '-';
		return upload ? text : formatRemote(remote, text, stale);
	};
	return renderCollapsible('aggregate:' + node.tag + ':' + direction, upload ? _('Upload policy') : _('Download policy'), [
		renderParameters([
			[ _('Data policy'), !p.aggregation_enabled ? _('leg0 only (leg1 if leg0 fails)') : (p.leg0_traffic_saving ? _('Switch to leg1 after activation') : _('Aggregate after activation')),
				_('Configured by the client for this direction. Traffic-saving waits on healthy leg1 backpressure; a missing or stalled leg1 lets leg0 take over. Control traffic may use either leg. UDP is independent.') ],
			[ _('Activation: 1 OR 2 OR 3'), p.aggregation_enabled ? _('Any enabled condition activates leg1') : _('Disabled by master switch'),
				_('Per connection and direction: condition 1 OR condition 2 OR condition 3. All disabled means no activation. Activation persists for the connection lifetime; there is no low-rate deactivation.') ],
			[ _('1. leg0 is the bottleneck'), p.activation_on_queue ? _('Enabled') : _('Disabled'),
				_('Unsent data stay at or above half of the current unsent limit for the activation window, and leg0\'s delivery rate has stopped growing (leg0 has left slow start).') ],
			[ _('2. Average TX rate'), p.activation_threshold_mbps ? p.activation_threshold_mbps + ' Mbps' : _('Disabled'),
				_('Sender average application rate over the activation window. Zero disables this condition.') ],
			[ _('3. Cumulative bytes / Minimum rate'), (p.activation_after_bytes ? formatBytes(p.activation_after_bytes) : _('Disabled')) + ' · ' + (p.activation_after_bytes_min_mbps ? p.activation_after_bytes_min_mbps + ' Mbps' : _('No rate gate')),
				_('Cumulative accepted application bytes AND the minimum average rate over a complete window. The rate gate applies only to condition 3. Zero bytes disables condition 3; zero minimum removes the gate.') ],
			[ _('Activation window'), formatDuration(p.activation_window_ms), _('Sender sampling interval for rate and sustained queue checks.') ],
			[ _('Unsent data: ceiling · live'), '%s · %s'.format(formatBytes(p.queue_bytes), live(sender.unsent_limit_bytes)),
				_('Data waiting to be assigned to a path. The live limit follows the delivery rate of the carrying paths (about 10 ms of data, at least 1 MiB) and is the largest among open connections.') ],
			[ _('Send history: ceiling · live'), '%s · %s'.format(ceiling(p.send_buffer_bytes, upload ? p.effective_send_buffer_bytes : null), live(sender.history_limit_bytes)),
				_('Bytes retained at the sender until cumulative Data ACK, both paths and unsent data included. The live limit is about twice the bandwidth-delay product within the sender\'s fair memory share, largest among open connections.') ],
			[ _('Receive window: ceiling · fair share'), '%s · %s'.format(ceiling(p.receive_window_bytes, upload ? null : p.effective_receive_window_bytes), upload ? _('server share') : formatBytes(node.memory?.receive_share_bytes)),
				_('Window at the receiver: server for upload, client for download. The fair share is the level at which the receiver\'s memory is divided by demand (max-min): a connection whose window limits its sender may grow up to it, while the others keep what they use. It is not the window of any one connection.') ],
			[ _('Path stall timeout floor'), p.path_stall_timeout_min_ms ? formatDuration(p.path_stall_timeout_min_ms) : _('Adaptive'),
				_('Optional lower bound on adaptive sender no-progress detection. Applies to either path, not a fixed retransmission or disconnect timer.') ]
		])
	]);
}

function aggregateState(node) {
	const logical = node.logical || {};
	if (logical.state !== 'traffic_saving')
		return logical.state;
	// Guard inconsistent snapshots without using a zero transfer rate as proof
	// of a dead path. Per-session remote-mode validation belongs to sing-box.
	const legs = Array.isArray(node.legs) ? node.legs : [];
	if (number(logical.connections) === 0)
		return legs.some(leg => number(leg.udp_current?.rx_bytes_per_second) + number(leg.udp_current?.tx_bytes_per_second) > 0) ? 'preferred_only' : 'idle';
	const booster = legs.find(leg => leg.id === 1);
	return number(booster?.connections) > 0 ? 'traffic_saving' : 'booster_degraded';
}

function renderAggregate(node, stale) {
	const logical = node.logical || {},
	      current = logical.current || {},
	      peak = logical.peak || {},
	      cumulative = logical.cumulative || {},
	      parameters = node.parameters || {},
	      memory = node.memory || {},
	      recovery = node.recovery,
	      localSender = logical.local_sender || {},
	      remoteSender = logical.remote_sender || {},
	      remoteSnapshot = remoteSender.updated_at ? remoteSender : null;
	return E('section', { 'class': 'mp-panel mp-aggregate' }, [
		E('div', { 'class': 'mp-panel-header' }, [
			E('div', {}, [
				E('h3', {}, [ displayTag(node.tag) ]),
				E('div', { 'class': 'mp-panel-subtitle' }, [ node.aggregation_server || '-' ])
			]),
			renderState(aggregateState(node), stale)
		]),
		E('div', { 'class': 'mp-metrics' }, [
			renderMetric(_('TCP connections'), String(number(logical.connections))),
			renderMetric(_('Download'), formatRate(current.rx_bytes_per_second), 'mp-rx'),
			renderMetric(_('Upload'), formatRate(current.tx_bytes_per_second), 'mp-tx'),
			renderMetric(_('Cumulative traffic'), formatBytes(number(cumulative.rx_bytes) + number(cumulative.tx_bytes)))
		]),
		renderCollapsible('aggregate:' + node.tag + ':traffic', _('Traffic'), [
			E('div', { 'class': 'mp-traffic-row' }, [
				E('span', {}, [ _('Current') ]),
				E('strong', { 'class': 'mp-rx' }, [ _('RX %s').format(formatRate(current.rx_bytes_per_second)) ]),
				E('strong', { 'class': 'mp-tx' }, [ _('TX %s').format(formatRate(current.tx_bytes_per_second)) ])
			]),
			E('div', { 'class': 'mp-traffic-row' }, [
				E('span', {}, [ _('Since process start') ]),
				E('strong', { 'class': 'mp-rx' }, [ _('RX %s').format(formatBytes(cumulative.rx_bytes)) ]),
				E('strong', { 'class': 'mp-tx' }, [ _('TX %s').format(formatBytes(cumulative.tx_bytes)) ])
			]),
			E('div', { 'class': 'mp-traffic-row' }, [
				E('span', {}, [ _('Peak 1-second average') ]),
				E('strong', { 'class': 'mp-rx', 'title': peak.rx_at ? formatTime(peak.rx_at) : '-' }, [ _('RX %s').format(formatRate(peak.rx_bytes_per_second)) ]),
				E('strong', { 'class': 'mp-tx', 'title': peak.tx_at ? formatTime(peak.tx_at) : '-' }, [ _('TX %s').format(formatRate(peak.tx_bytes_per_second)) ])
			])
		]),
		renderCollapsible('aggregate:' + node.tag + ':state', _('Aggregation state'), [
			renderParameters([
				[ _('Upload modes'), directionModes(logical.upload_states) + (stale ? _(' (stale)') : ''), _('Current connections by sender policy: leg0 before activation; aggregate uses both; leg1 is traffic-saving; leg0 fallback permits recovery; failover uses the surviving path. Busy leg1 writers do not cause fallback.') ],
				[ _('Download modes'), directionModes(logical.download_states) + (stale ? _(' (stale)') : ''), _('Server-reported modes for current connections. Missing or stale samples are Unknown. Aggregate and traffic-saving modes also require the same connection to have a locally attached booster; zero throughput alone does not invalidate a mode.') ]
			]),
			renderParameters([
				[ _('TCP and UDP failover'), recovery?.enabled ? _('Enabled') : _('Disabled'), _('Optional recovery is independent of the aggregation switches. With recovery disabled, no recovery probes or UDP relay are created.') ],
				...(recovery?.enabled ? [
					[ _('Recovery paths'), number(recovery.usable_mask) ? 'TCP leg%d · UDP leg%d'.format(number(recovery.tcp_path), number(recovery.udp_path)) : _('Unavailable'), _('Current TCP control path and selected UDP leg. UDP retains its own preference. A zero usable mask means no path is currently healthy.') ],
					[ _('Failure timeout / Stable return'), '%s · %s'.format(formatDuration(recovery.failover_timeout_ms), formatDuration(recovery.failback_delay_ms)), _('No fresh reply timeout · continuous healthy period before returning after a previously healthy path fails. First healthy discovery at startup has no return delay. Values are controlled by the client and synchronized to the server.') ]
				] : []),
				[ _('Aggregation server'), node.aggregation_server || '-', 'Remote multipath inbound used to join both child legs.' ],
				[ _('UDP outbound'), displayTag(node.udp_outbound), _('Preferred UDP child. Without recovery it forwards directly; with recovery both paths use the same server UDP relay. UDP is not aggregated.') ],
				[ _('TCP Fast Open'), node.tcp_fast_open ? _('Enabled') : _('Disabled'), 'Whether multipath connection setup can send early data. The child path must also support TCP Fast Open.' ],
				[ _('Frame size'), formatBytes(parameters.frame_size), _('Maximum DATA payload in either direction, excluding headers. Short frames and incremental reads remain supported.') ],
				[ _('Handshake timeout'), formatDuration(parameters.handshake_timeout_ms), 'Maximum time allowed for a multipath leg handshake.' ],
				[ _('Last activation'), activationDescription(logical.last_activation), 'Most recent reason leg 1 was activated, with the observed trigger value when available.' ]
			])
		]),
		...['upload', 'download'].map(direction => renderDirectionPolicy(node, direction, remoteSnapshot, stale)),
		renderCollapsible('aggregate:' + node.tag + ':buffers', _('Live buffers'), [
			renderParameters([
				[ _('Connection send history'), '%s %s (%s %s) · %s %s'.format(
					_('Upload'), formatBytes(localSender.replay_bytes), _('peak'), formatBytes(localSender.replay_peak_bytes),
					_('Download'), formatRemote(remoteSnapshot, '%s (%s %s)'.format(formatBytes(remoteSender.replay_bytes), _('peak'), formatBytes(remoteSender.replay_peak_bytes)), stale)), _('Each direction: logical bytes accepted but not yet Data-ACKed, including both paths and unsent data. Current is summed across active connections. Peak is the maximum of sampled node totals and observed per-connection peaks since process start; it is not an exact continuous aggregate high-water mark. Download is remote telemetry.') ],
				[ _('Repairs'), '%s %s / %d / %d · %s %s'.format(
					_('Upload'), formatBytes(localSender.fallback_bytes), number(localSender.fallback_frames), number(localSender.replay_timeouts),
					_('Download'), formatRemote(remoteSender, '%s / %d / %d'.format(formatBytes(remoteSender.fallback_bytes), number(remoteSender.fallback_frames), number(remoteSender.replay_timeouts)), stale)), _('Each direction, cumulative since process start: repaired bytes / repaired ranges / path stall detections. Repairs cover receiver-dropped ranges, failed or stalled paths and opportunistic reinjection. A stall can recover before any repair. These are not TCP/QUIC retransmissions or IP packet loss counters.') ],
				[ _('Opportunistic / tail reinjection'), '%s %d · %d (%s) · %s %s'.format(
					_('Upload'), number(localSender.opportunistic_reinjections), number(localSender.tail_reinjections), formatBytes(localSender.tail_reinjection_bytes),
					_('Download'), formatRemote(remoteSender, '%d · %d (%s)'.format(number(remoteSender.opportunistic_reinjections), number(remoteSender.tail_reinjections), formatBytes(remoteSender.tail_reinjection_bytes)), stale)), _('Each direction, cumulative: head data resent on an idle path because the other path held the connection head back · data resent at the end of a transfer because the slower path would deliver it later (bytes). Whichever copy arrives first is used.') ],
				[ _('Sender backpressure'), '%s %d / %s · %s %s'.format(
					_('Upload'), number(localSender.backpressure_events), formatDuration(localSender.backpressure_duration_ms),
					_('Download'), formatRemote(remoteSender, '%d / %s'.format(number(remoteSender.backpressure_events), formatDuration(remoteSender.backpressure_duration_ms)), stale)), _('Each direction, summed across connections since process start: wait count / accumulated wait time for pending-send or retained-history capacity. This is not the longest stall or network queueing delay. Shared-memory pressure has separate counters.') ],
				[ _('Reorder buffer'), '%s / %d (%s %s / %d)'.format(
					formatBytes(logical.reorder_bytes), number(logical.reorder_pages), _('peak flow'), formatBytes(logical.reorder_peak_bytes), number(logical.reorder_peak_pages)), _('Out-of-order receive storage: bytes / 16 KiB pages. Current is summed across active connections. Each peak is the largest per-connection peak among currently active connections; it may disappear when a connection closes. Byte and page peaks may occur at different times. Pages are not wire frames.') ],
				[ _('Memory usage'), '%s %s / %s / %s · %s %s'.format(
					_('Local'), formatBytes(memory.used_bytes), formatBytes(memory.peak_used_bytes), formatBytes(memory.limit_bytes),
					_('Remote'), formatRemote(remoteSnapshot, '%s / %s'.format(formatBytes(remoteSender.memory_used_bytes), formatBytes(remoteSender.memory_peak_used_bytes)), stale)), _('Local current / peak / limit memory, followed by remote current / peak memory. Remote values come from server telemetry.') ],
				[ _('Local memory regions'), '%s %s · %s %s · %s %s · %s %s'.format(
					_('TX'), formatBytes(memory.tx_bytes), _('RX'), formatBytes(memory.rx_bytes), _('reserved'), formatBytes(memory.reserved_bytes), _('cache'), formatBytes(memory.cached_bytes)), _('Transmit payload · receive pages · fixed session reservations · reusable cache. Transmit and receive borrow from each other but always leave the other side a reserve.') ],
				[ _('Fair shares'), '%s %d · %s %d · %s %s'.format(
					_('senders'), number(memory.active_senders), _('receivers'), number(memory.active_receivers), _('receive window'), formatBytes(memory.receive_share_bytes)), _('Sessions that moved data within the last second, and the receive window each active receiver currently gets.') ],
				[ _('Memory pressure'), '%s %s / %d / %d · %s %s'.format(
					_('Local'), memory.pressure ? _('Active') : _('Normal'), number(memory.pressure_events), number(memory.backpressure_events),
					_('Remote'), formatRemote(remoteSnapshot, '%s / %d / %d'.format(remoteSender.memory_pressure ? _('Active') : _('Normal'), number(remoteSender.memory_pressure_events), number(remoteSender.memory_backpressure_events)), stale)), 'Each side: pressure state / pressure event count / memory backpressure event count.' ],
				[ _('Remote sender status'), !remoteSender.available ? _('Unavailable') :
					(stale || remoteSender.stale ? _('Stale') : (remoteSender.updated_at ? _('Fresh') : _('Historical totals only'))) + (remoteSender.updated_at ? ' · ' + formatTime(remoteSender.updated_at) : ''), _('Remote telemetry availability and freshness. With no active sample, historical totals may remain. Stale values are retained and marked, not treated as live measurements. Timestamp: last received update.') ],
				[ _('Connections since start'), String(number(logical.connections_total)), 'Total logical TCP connections created since this sing-box process started.' ]
			])
		])
	]);
}

function renderFlows(flows) {
	flows = Array.isArray(flows) ? flows : [];
	const rows = flows.map((flow) => {
		const current = flow.current || {}, cumulative = flow.cumulative || {};
		return E('tr', {}, [
			E('td', { 'title': '%s · #%s'.format(flow.destination || '-', flow.session_id || '-') }, [ flow.destination || '-' ]),
			E('td', {}, [ '#' + (flow.session_id || '-') ]),
			E('td', {}, [ formatAge(flow.age_seconds) ]),
			E('td', { 'class': 'mp-rx' }, [ formatRate(current.rx_bytes_per_second) ]),
			E('td', { 'class': 'mp-tx' }, [ formatRate(current.tx_bytes_per_second) ]),
			E('td', {}, [ formatBytes(number(cumulative.rx_bytes) + number(cumulative.tx_bytes)) ])
		]);
	});
	if (!rows.length)
		rows.push(E('tr', {}, E('td', { 'class': 'mp-flow-empty', 'colspan': 6 }, [ _('No active flows in the latest sample.') ])));
	return E('div', { 'class': 'mp-table-wrap' }, E('table', { 'class': 'mp-flow-table' }, [
		E('thead', {}, E('tr', {}, [
			E('th', {}, [ _('Destination') ]),
			E('th', {}, [ _('Session') ]),
			E('th', {}, [ _('Age') ]),
			E('th', {}, [ _('Download') ]),
			E('th', {}, [ _('Upload') ]),
			E('th', {}, [ _('Total') ])
		])),
		E('tbody', {}, rows)
	]));
}

function renderLeg(nodeTag, leg, stale, remoteSender, recovery) {
	// Closed-session totals do not imply a current remote path or memory sample.
	const remoteSnapshot = remoteSender?.updated_at ? remoteSender : null;
	const current = leg.current || {}, cumulative = leg.cumulative || {}, frames = leg.frames || {},
	      peak = leg.peak || {},
	      udpCurrent = leg.udp_current || {}, udpCumulative = leg.udp_cumulative || {},
	      title = leg.id === 0 ? _('leg0 · Preferred') : _('leg1 · Secondary'),
	      parameterEntries = [
			[ _('Remote scheduler estimate'), formatRemote(remoteSnapshot, number(leg.remote_delivery_bytes_per_second) > 0 ? '%s · %s %s · %s %s'.format(
				formatRate(leg.remote_delivery_bytes_per_second), _('Feedback RTT'), formatLatency(leg.remote_delivery_rtt_max_ms),
				_('minimum'), formatLatency(leg.remote_delivery_rtt_min_ms)) : _('No delivery sample'), stale), _('Sum of remote delivery-rate estimates across connections sending on this leg (bytes sent within the last 3 s, or still in flight), not current throughput or link capacity. Idle connections keep outdated estimates and are excluded. Feedback RTT includes DATA on this leg and the first feedback copy to return on either leg, including queueing: largest smoothed RTT / smallest recorded RTT.') ],
			[ _('In flight / limit'), '%s %s / %s · %s %s'.format(
					_('Upload'), formatBytes(leg.outstanding_bytes), formatBytes(leg.pipeline_limit_bytes),
					_('Download'), formatRemote(remoteSnapshot, '%s / %s'.format(formatBytes(leg.remote_outstanding_bytes), formatBytes(leg.remote_pipeline_limit_bytes)), stale)), _('Each direction: bytes sent on this path and not yet confirmed by a path receipt · the most this path may hold (only bounded until its first delivery sample). Summed across active connections. Download is remote telemetry.') ],
			[ _('Feedback frames'), _('TX %d · RX %d').format(number(leg.feedback_frames_sent), number(leg.feedback_frames_received)), _('Window feedback frames sent and received on this leg since process start. Feedback uses the least blocked leg and copies the other leg at least every 20 ms, so both legs normally carry some.') ],
			[ _('Writer queue'), '%s %s (%s %s) · %s %s'.format(
					_('Upload'), formatBytes(leg.backlog_bytes), _('peak'), formatBytes(leg.peak_backlog_bytes),
					_('Download'), formatRemote(remoteSnapshot, '%s (%s %s)'.format(formatBytes(leg.remote_backlog_bytes), _('peak'), formatBytes(leg.remote_peak_backlog_bytes)), stale)), _('Each direction: bytes queued to this leg\'s writer and not yet handed to the child transport. Current is summed across active connections; peak since process start. Download is remote telemetry.') ],
			[ _('Writer state'), '%s %s / %s · %s %s'.format(
					_('Upload'), formatBytes(leg.writing_bytes), formatDuration(leg.write_blocked_ms),
					_('Download'), formatRemote(remoteSnapshot, '%s / %s'.format(formatBytes(leg.remote_writing_bytes), formatDuration(leg.remote_write_blocked_ms)), stale)), _('Each direction: bytes currently held by writers, summed across connections / longest current write-blocked duration among active connections. Download is reported by the remote sender.') ],
			[ _('Frames'), _('TX %d · RX %d').format(number(frames.tx), number(frames.rx)), 'Frames sent on this leg · frames received on this leg.' ],
			[ _('Leg lifecycle'), '%s %d · %s %d · %s %s'.format(
				_('joins'), number(leg.join_count), _('attempts'), number(leg.attempt_count), _('remote failures'), formatRemote(remoteSender, String(number(leg.remote_failure_count)), stale)), _('Since process start: attached leg transports · business TCP dial attempts (without recovery, leg0 counts logical connections) · reported remote failures, including closed connections. Shared recovery probes are excluded. An attached lazy transport may still be handshaking; unreported remote events cannot be counted.') ],
			[ _('Peak 1-second speed'), '%s · %s'.format(
				_('RX %s').format(formatRate(peak.rx_bytes_per_second)), _('TX %s').format(formatRate(peak.tx_bytes_per_second))), 'Peak one-second average speed since process start: received rate · transmitted rate.' ],
			[ _('Probe RTT (active flows)'), '%s %s · %s %s · %s %s · %s %s–%s · %s %s'.format(
				_('latest'), formatLatency(leg.rtt_latest_ms), _('average'), formatLatency(leg.rtt_average_ms), _('EWMA'), formatLatency(leg.rtt_ewma_ms),
				_('range'), formatLatency(leg.rtt_min_ms), formatLatency(leg.rtt_max_ms), _('jitter'), formatLatency(leg.rtt_jitter_ms)), _('Same-leg multipath ping/pong RTT, including child transport queueing. Active connections only: sample-weighted latest value · mean across samples · sample-weighted EWMA · minimum-maximum · sample-weighted jitter. Closed connections are excluded; one sample cannot characterize variability.') ],
			[ _('Probe health (active flows)'), '%s %d · %s %d · %s'.format(
				_('sent'), number(leg.probe_sent), _('timeouts'), number(leg.probe_timeout), formatPercent(leg.probe_timeout, leg.probe_sent)), _('Active connections only: probes sent · probe timeouts · timeout/sent ratio. These counters can decrease when connections close. A pending probe is not yet a success or timeout; zero timeouts with few samples does not establish link quality. This is not raw IP packet loss.') ]
	      ];
	if (recovery?.enabled) {
		const health = recovery.paths?.[leg.id] || {},
		      age = (ms) => number(ms) < 0 ? '-' : formatDuration(ms);
		parameterEntries.unshift(
			[ _('Shared recovery health'), stale ? _('Stale') : (health.healthy ? _('Healthy') : _('Unavailable')), _('Requires fresh TCP and native UDP replies on this child. Shared by all flows. This is reachability, not the per-flow probe loss estimate.') ],
			[ _('TCP reply age / UDP reply age / Healthy for'), '%s · %s · %s'.format(age(health.tcp_reply_age_ms), age(health.udp_reply_age_ms), age(health.stable_ms)), _('Time since the last valid TCP reply · time since the last valid UDP reply · continuous healthy duration. Missing samples are shown as a dash.') ],
			[ _('Times unavailable'), recoveryOutages(health), _('Since process start: how often this healthy child stopped replying in time and was declared unavailable · when the latest such outage began and how long it lasted · which reply was missing. A short continuous healthy duration with zero per-flow probe timeouts is normal: closed connections drop their probe counters.') ],
			[ _('Healthy / unhealthy time'), recoveryHealthTotals(health), _('Since process start: total time this child was healthy · total time it was not, including the wait for its first replies · healthy share.') ],
			[ _('Recovery role'), '%s · %s'.format(number(recovery.tcp_path) === leg.id ? _('TCP control') : _('TCP standby or aggregation'), number(recovery.udp_path) === leg.id ? _('UDP selected') : _('UDP standby')), _('TCP returns to leg0 after the stability period. UDP returns to its separately configured preferred leg.') ]
		);
	}
	if (leg.remote_last_failure_stage)
		parameterEntries.push([ _('Last remote failure stage'), formatRemote(remoteSnapshot, legEventStageLabel(leg.remote_last_failure_stage), stale), _('Last remote failure stage reported by an active connection. Unlike the cumulative failure counter, this detail is not retained after that connection closes.') ]);
	if (leg.udp_selected || recovery?.enabled || number(udpCumulative.rx_bytes) || number(udpCumulative.tx_bytes)) {
		parameterEntries.push(
			[ _('UDP traffic'), '%s · %s · %s · %s'.format(
				_('RX %s').format(formatRate(udpCurrent.rx_bytes_per_second)),
				_('TX %s').format(formatRate(udpCurrent.tx_bytes_per_second)),
				_('RX %s').format(formatBytes(udpCumulative.rx_bytes)),
				_('TX %s').format(formatBytes(udpCumulative.tx_bytes))), 'UDP current RX rate · current TX rate · cumulative RX bytes · cumulative TX bytes. UDP uses the selected child only.' ]
		);
	}
	return E('section', { 'class': 'mp-panel mp-leg' + leg.id }, [
		E('div', { 'class': 'mp-panel-header' }, [
			E('div', {}, [
				E('h3', {}, [ title ]),
				E('div', { 'class': 'mp-panel-subtitle' }, [ '%s · %s'.format(displayTag(leg.tag), leg.type || '-') ])
			]),
			renderState(leg.state, stale)
		]),
		E('div', { 'class': 'mp-metrics' }, [
			renderMetric(_('Connections'), String(number(leg.connections))),
			renderMetric(_('Download'), formatRate(current.rx_bytes_per_second), 'mp-rx'),
			renderMetric(_('Upload'), formatRate(current.tx_bytes_per_second), 'mp-tx'),
			renderMetric(_('Cumulative traffic'), formatBytes(number(cumulative.rx_bytes) + number(cumulative.tx_bytes)))
		]),
		E('div', { 'class': 'mp-traffic-row' }, [
			E('span', { 'title': _('Traffic on this leg since process start, including TCP payload and UDP when this child is selected for UDP. Download is RX; upload is TX. Protocol overhead is excluded.') }, [ _('Cumulative traffic') ]),
			E('strong', { 'class': 'mp-rx' }, [ _('Download') + ' ' + formatBytes(cumulative.rx_bytes) ]),
			E('strong', { 'class': 'mp-tx' }, [ _('Upload') + ' ' + formatBytes(cumulative.tx_bytes) ])
		]),
		E('div', { 'class': 'mp-mode-row' }, [
			E('span', {}, [ _('Carrying'), E('strong', {}, [ String(number(leg.carrying_connections)) ]) ]),
			E('span', {}, [ _('Standby'), E('strong', {}, [ String(number(leg.standby_connections)) ]) ]),
			E('span', {}, [ _('Connecting'), E('strong', {}, [ String(number(leg.connecting_connections)) ]) ]),
			E('span', {}, [ _('Retrying'), E('strong', {}, [ String(number(leg.retrying_connections)) ]) ])
		]),
		renderCollapsible('leg:' + leg.id + ':' + leg.tag + ':parameters', _('Leg parameters and counters'), [
			renderParameters(parameterEntries),
			renderLegEvent(nodeTag, leg)
		]),
		renderCollapsible('leg:' + leg.id + ':' + leg.tag + ':flows', _('Top 10 flows by current speed'), [
			renderFlows(leg.top_flows)
		])
	]);
}

function lineStrength(rate) {
	rate = number(rate);
	return Math.max(2, Math.min(7, 2 + Math.log10(rate + 1) * .72));
}

function renderConnector(leg) {
	const current = leg.current || {}, tx = number(current.tx_bytes_per_second), rx = number(current.rx_bytes_per_second);
	return E('div', { 'class': 'mp-connector mp-link' + leg.id }, [
		E('div', { 'class': 'mp-link-label' }, [
			E('span', { 'class': 'mp-tx' }, [ _('TX %s').format(formatRate(tx)) ]),
			E('span', { 'class': 'mp-rx' }, [ _('RX %s').format(formatRate(rx)) ])
		]),
		E('div', {
			'class': 'mp-link-lane mp-link-tx',
			'style': '--lane-size:%spx;--lane-opacity:%s'.format(lineStrength(tx).toFixed(1), tx ? '.95' : '.25')
		}),
		E('div', {
			'class': 'mp-link-lane mp-link-rx',
			'style': '--lane-size:%spx;--lane-opacity:%s'.format(lineStrength(rx).toFixed(1), rx ? '.95' : '.25')
		})
	]);
}

function normalizeDocuments(result) {
	const documents = Array.isArray(result?.nodes) ? result.nodes : [];
	return documents.filter((document) => document?.schema_version === 5 && document?.node)
		.sort((left, right) => String(left.node.tag).localeCompare(String(right.node.tag)));
}

return view.extend({
	selectedTag: null,
	root: null,
	result: null,
	error: null,

	load() {
		return Promise.all([
			L.resolveDefault(callMultipathStatus(), { nodes: [] }),
			L.resolveDefault(callSingBoxFeatures(), {})
		]);
	},

	render(data) {
		const [result, features] = Array.isArray(data) ? data : [data, null];
		this.result = result;
		this.features = features;
		this.root = E('div', { 'class': 'mp-page' });
		this.renderStatus();
		poll.add(() => callMultipathStatus().then((next) => {
			this.result = next;
			this.error = null;
			this.renderStatus();
		}).catch((err) => {
			this.error = err;
			this.renderStatus();
		}), 1);
		return E([ E('style', [ css ]), this.root ]);
	},

	renderStatus() {
		const documents = normalizeDocuments(this.result);
		if (!documents.some((document) => document.node.tag === this.selectedTag))
			this.selectedTag = documents[0]?.node?.tag || null;
		const selected = documents.find((document) => document.node.tag === this.selectedTag),
		      generated = selected ? new Date(selected.generated_at).getTime() : 0,
		      stale = !!selected && (!generated || Date.now() - generated > 3000),
		      content = [];

		content.push(E('div', { 'class': 'mp-toolbar' }, [
			E('div', {}, [
				E('h2', {}, [ _('Multipath Status') ]),
				E('div', { 'class': 'mp-toolbar-meta' }, [
					selected ? _('Updated %s · process started %s').format(formatTime(selected.generated_at), formatTime(selected.process_started_at)) : _('Waiting for sing-box status data.')
				])
			]),
			documents.length ? E('div', { 'class': 'mp-selector' }, [
				E('label', { 'for': 'mp-node-selector' }, [ _('Multipath outbound') ]),
				E('select', {
					'id': 'mp-node-selector',
					'change': (event) => {
						this.selectedTag = event.target.value;
						this.renderStatus();
					}
				}, documents.map((document) => E('option', {
					'value': document.node.tag,
					'selected': document.node.tag === this.selectedTag ? '' : null
				}, [ displayTag(document.node.tag) ])))
			]) : ''
		]));

		if (this.error)
			content.push(E('div', { 'class': 'mp-notice' }, [ _('Failed to read multipath status: %s').format(this.error) ]));
		else if (stale)
			content.push(E('div', { 'class': 'mp-notice' }, [ _('Multipath status data is stale.') ]));
		// The OpenWrt feeds ship sing-box without Multipath; its version
		// names the fork when the right build is installed.
		if (typeof this.features?.version === 'string' && !/multipath/.test(this.features.version))
			content.push(E('div', { 'class': 'mp-notice' }, [ _('The installed sing-box (%s) has no Multipath support. Multipath nodes need the singbox-multipath build of sing-box on this device; the sing-box package from the OpenWrt feeds cannot run them.').format(this.features.version || _('unknown version')) ]));
		if (this.result?.incompatible_schemas?.length)
			content.push(E('div', { 'class': 'mp-notice' }, [ _('Unsupported status schema: %s. This page requires singbox-multipath beta10 status schema 5; upgrade sing-box on both endpoints and restart HomeProxy.').format(this.result.incompatible_schemas.join(', ')) ]));

		if (!selected) {
			content.push(E('div', { 'class': 'mp-empty' }, [ _('No multipath status data is available.') ]));
		} else {
			const node = selected.node,
			      legs = Array.isArray(node.legs) ? node.legs : [],
			      leg0 = legs.find((leg) => leg.id === 0) || { id: 0 },
			      leg1 = legs.find((leg) => leg.id === 1) || { id: 1 };
			content.push(E('div', { 'class': 'mp-topology' }, [
				renderAggregate(node, stale),
				renderConnector(leg0),
				renderLeg(node.tag, leg0, stale, node.logical?.remote_sender, node.recovery),
				renderConnector(leg1),
				renderLeg(node.tag, leg1, stale, node.logical?.remote_sender, node.recovery)
			]));
		}

		dom.content(this.root, content);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
