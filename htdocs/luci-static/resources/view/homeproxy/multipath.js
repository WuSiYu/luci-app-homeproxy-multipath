/*
 * SPDX-License-Identifier: GPL-2.0-only
 *
 * Copyright (C) 2026 HomeProxy contributors
 */

'use strict';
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

const SVGNS = 'http://www.w3.org/2000/svg';
const viewStorageKey = 'homeproxy.multipath.view';
const dismissedEventPrefix = 'homeproxy.multipath.dismissed-event.';
const historyLength = 60;
const healthLength = 300;
const flowRows = 8;
const legColors = 4;

const css = `
.mp-page {
	--mp-panel: #fff; --mp-ink: #1d2630; --mp-muted: #5b6672; --mp-rule: #d8dee4; --mp-faint: #eef1f4;
	--mp-small: #0d7a68; --mp-small-bg: #dcf1ec; --mp-bulk: #a65810; --mp-bulk-bg: #faead6;
	--mp-good: #1e7b3c; --mp-good-bg: #e3f3e7; --mp-warn: #9a5800; --mp-warn-bg: #fff2dc; --mp-bad: #c3392c; --mp-bad-bg: #fde7e4;
	--mp-info: #1d5aa0; --mp-l0: #1d5aa0; --mp-l1: #5d9ddc; --mp-l2: #8a96a2; --mp-l3: #8a63c4;
	--mp-mono: ui-monospace, "SF Mono", "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, monospace;
	--mp-hmi-bg: #0a0f13; --mp-hmi-panel: #0e161d; --mp-hmi-line: #243341; --mp-hmi-grid: #111c25; --mp-hmi-ink: #d3e0ea; --mp-hmi-dim: #7489a0;
	--mp-hmi-led: #8fe3ff; --mp-hmi-ghost: #13222c; --mp-hmi-casing: #2a3a48; --mp-hmi-core: #0b1218;
	--mp-hmi-good: #4fd27a; --mp-hmi-warn: #f2b13a; --mp-hmi-bad: #ff5a4f; --mp-hmi-idle: #3a4a58; --mp-hmi-small: #45d2b8; --mp-hmi-bulk: #f3a457;
	color: var(--mp-ink);
	font-family: system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif;
	font-size: 13px;
	line-height: 1.45;
}
@media (prefers-color-scheme: dark) {
	html:not([data-darkmode="false"]) .mp-page {
		--mp-panel: #1b2128; --mp-ink: #e4e9ee; --mp-muted: #a0acb8; --mp-rule: #34404b; --mp-faint: #232b33;
		--mp-small: #4ccab2; --mp-small-bg: #123a33; --mp-bulk: #f0a35a; --mp-bulk-bg: #3b2914;
		--mp-good: #5bc779; --mp-good-bg: #15301f; --mp-warn: #e7a83f; --mp-warn-bg: #3a2b12; --mp-bad: #ff7b6c; --mp-bad-bg: #3d1f1c;
		--mp-info: #7fb4f0; --mp-l0: #5e9fe8; --mp-l1: #a6cbf3; --mp-l2: #7e8a96; --mp-l3: #b896ee;
	}
}
html[data-darkmode="true"] .mp-page {
	--mp-panel: #1b2128; --mp-ink: #e4e9ee; --mp-muted: #a0acb8; --mp-rule: #34404b; --mp-faint: #232b33;
	--mp-small: #4ccab2; --mp-small-bg: #123a33; --mp-bulk: #f0a35a; --mp-bulk-bg: #3b2914;
	--mp-good: #5bc779; --mp-good-bg: #15301f; --mp-warn: #e7a83f; --mp-warn-bg: #3a2b12; --mp-bad: #ff7b6c; --mp-bad-bg: #3d1f1c;
	--mp-info: #7fb4f0; --mp-l0: #5e9fe8; --mp-l1: #a6cbf3; --mp-l2: #7e8a96; --mp-l3: #b896ee;
}
.mp-page * { box-sizing: border-box; }
.mp-page h2, .mp-page h3, .mp-page h4 { font-family: inherit; border: 0; padding: 0; background: none; color: inherit; text-transform: none; letter-spacing: 0; }
.mp-stack { display: flex; flex-direction: column; gap: 14px; }
.mp-page [hidden] { display: none !important; }
.mp-n { font-family: var(--mp-mono); font-variant-numeric: tabular-nums; }
.mp-toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 10px 16px; margin: 12px 0 12px; }
.mp-toolbar h2 { margin: 0 0 3px; font-size: 21px; font-weight: 600; }
.mp-meta { color: var(--mp-muted); font-size: 12.8px; font-variant-numeric: tabular-nums; }
.mp-title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.mp-state { padding: 2px 8px; border: 1px solid currentColor; border-radius: 999px; font-size: 11.8px; font-weight: 600; white-space: nowrap; }
.mp-state-good { color: var(--mp-good); background: var(--mp-good-bg); } .mp-state-warn { color: var(--mp-warn); background: var(--mp-warn-bg); }
.mp-state-bad { color: var(--mp-bad); background: var(--mp-bad-bg); } .mp-state-idle { color: var(--mp-muted); background: var(--mp-faint); }
.mp-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.mp-seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--mp-rule); border-radius: 7px; overflow: hidden; background: var(--mp-faint); }
.mp-seg button { appearance: none; border: 0; margin: 0; background: transparent; color: var(--mp-muted); font: inherit; font-size: 13.1px; padding: 5px 11px; min-height: 32px; height: auto; min-width: 0; line-height: 1.3; text-transform: none; text-shadow: none; cursor: pointer; white-space: nowrap; border-radius: 0; box-shadow: none; }
.mp-seg button + button { border-left: 1px solid var(--mp-rule); }
.mp-seg button:hover { color: var(--mp-ink); }
.mp-seg button[aria-pressed="true"] { background: var(--mp-panel); color: var(--mp-ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--mp-info); }
.mp-page button:focus-visible, .mp-page select:focus-visible, .mp-page summary:focus-visible { outline: 2px solid var(--mp-info); outline-offset: 2px; }
.mp-selector { display: flex; align-items: center; gap: 8px; color: var(--mp-muted); font-size: 12.8px; }
.mp-selector select { min-width: 160px; }
.mp-notice { border: 1px solid var(--mp-warn); color: var(--mp-warn); background: var(--mp-warn-bg); border-radius: 7px; padding: 8px 12px; margin-bottom: 12px; }
.mp-empty { border: 1px solid var(--mp-rule); background: var(--mp-panel); padding: 28px; text-align: center; color: var(--mp-muted); border-radius: 8px; }
.mp-body { display: flex; flex-direction: column; gap: 14px; }
.mp-card { background: var(--mp-panel); border: 1px solid var(--mp-rule); border-radius: 9px; padding: 13px 15px; min-width: 0; }
.mp-card-flush { padding: 4px 0 0; }
.mp-card h3 { margin: 0 0 9px; padding: 0; border: 0; background: none; font-size: 14.7px; font-weight: 650; letter-spacing: 0; color: inherit; }
.mp-card h3 small { font-weight: 400; color: var(--mp-muted); margin-left: 6px; font-size: 12.5px; }
.mp-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; padding: 8px 15px 0; }
.mp-card-head h3 { margin: 0; }
.mp-scroll { overflow-x: auto; overflow-y: hidden; }
.mp-legend { display: flex; flex-wrap: wrap; gap: 5px 16px; font-size: 12.5px; color: var(--mp-muted); padding: 7px 15px 11px; }
.mp-legend span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.mp-sw { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.mp-sw-wide { width: 16px; height: 6px; border-radius: 2px; }
.mp-sw-hatch { width: 16px; height: 10px; border-radius: 2px; background: repeating-linear-gradient(45deg, var(--mp-small) 0 2px, var(--mp-small-bg) 2px 5px); }
.mp-sw-small { background: var(--mp-small); } .mp-sw-bulk { background: var(--mp-bulk); } .mp-sw-bad { background: var(--mp-bad); } .mp-sw-rest { background: var(--mp-l2); }
.mp-bg-l0 { background: var(--mp-l0); } .mp-bg-l1 { background: var(--mp-l1); } .mp-bg-l2 { background: var(--mp-l2); } .mp-bg-l3 { background: var(--mp-l3); }
.mp-s-l0 { stroke: var(--mp-l0); } .mp-s-l1 { stroke: var(--mp-l1); } .mp-s-l2 { stroke: var(--mp-l2); } .mp-s-l3 { stroke: var(--mp-l3); }
.mp-f-l0 { fill: var(--mp-l0); } .mp-f-l1 { fill: var(--mp-l1); } .mp-f-l2 { fill: var(--mp-l2); } .mp-f-l3 { fill: var(--mp-l3); }
.mp-stale .mp-live { opacity: .45; }

.mp-diagram { display: block; width: 100%; min-width: 780px; height: auto; }
.mp-diagram text { font-family: inherit; fill: var(--mp-ink); font-size: 12px; }
.mp-diagram .mp-num { font-family: var(--mp-mono); font-variant-numeric: tabular-nums; }
.mp-diagram .mp-mut { fill: var(--mp-muted); }
.mp-diagram .mp-lbl { font-size: 11px; fill: var(--mp-muted); }
.mp-diagram .mp-unit { font-size: 10.5px; fill: var(--mp-muted); }
.mp-diagram .mp-big { font-size: 22px; font-weight: 600; }
.mp-diagram .mp-mid { font-size: 14px; font-weight: 600; }
.mp-diagram .mp-blk { fill: var(--mp-faint); stroke: var(--mp-rule); }
.mp-diagram .mp-blk-title { font-size: 13px; font-weight: 650; }
.mp-diagram .mp-rule { stroke: var(--mp-rule); }
.mp-diagram .mp-track { fill: none; stroke: var(--mp-rule); stroke-width: 1.2; }
.mp-diagram .mp-lane { fill: none; stroke-linecap: round; opacity: .3; }
.mp-diagram .mp-lane-warn, .mp-diagram .mp-lane-bad, .mp-diagram .mp-lane-idle { fill: none; stroke-width: 2; stroke-dasharray: 4 5; opacity: .85; }
.mp-diagram .mp-lane-warn { stroke: var(--mp-warn); } .mp-diagram .mp-lane-bad { stroke: var(--mp-bad); }
.mp-diagram .mp-lane-idle { stroke: var(--mp-muted); stroke-width: 1.5; stroke-dasharray: 2 6; opacity: .7; }
.mp-diagram .mp-sched { fill: var(--mp-panel); stroke: var(--mp-ink); stroke-width: 1.2; }
.mp-diagram .mp-legbox { fill: transparent; stroke: transparent; }
.mp-diagram .mp-legbox.mp-sel { fill: var(--mp-faint); stroke: var(--mp-rule); }
.mp-diagram .mp-hit { fill: var(--mp-faint); fill-opacity: 0; stroke: none; }
.mp-diagram .mp-leg-g { cursor: pointer; }
.mp-diagram .mp-leg-g:hover .mp-hit { fill-opacity: .35; }
.mp-diagram .mp-leg-g:focus { outline: none; }
.mp-diagram .mp-leg-g:focus-visible .mp-hit { stroke: var(--mp-info); stroke-width: 2; }
.mp-diagram .mp-dots { pointer-events: none; }
.mp-diagram .mp-idle { opacity: .45; }
.mp-diagram .mp-leg-name { font-size: 14px; font-weight: 650; }
.mp-diagram .mp-pill-good { fill: var(--mp-good-bg); stroke: var(--mp-good); } .mp-diagram .mp-pt-good { fill: var(--mp-good); }
.mp-diagram .mp-pill-warn { fill: var(--mp-warn-bg); stroke: var(--mp-warn); } .mp-diagram .mp-pt-warn { fill: var(--mp-warn); }
.mp-diagram .mp-pill-bad { fill: var(--mp-bad-bg); stroke: var(--mp-bad); } .mp-diagram .mp-pt-bad { fill: var(--mp-bad); }
.mp-diagram .mp-pill-idle { fill: var(--mp-faint); stroke: var(--mp-rule); } .mp-diagram .mp-pt-idle { fill: var(--mp-muted); }
.mp-diagram .mp-pill-t { font-size: 11.5px; font-weight: 600; }
.mp-diagram .mp-dot-good { fill: var(--mp-good); } .mp-diagram .mp-dot-warn { fill: var(--mp-warn); }
.mp-diagram .mp-dot-bad { fill: var(--mp-bad); } .mp-diagram .mp-dot-idle { fill: var(--mp-muted); }
.mp-diagram .mp-p-small { fill: var(--mp-small); } .mp-diagram .mp-p-bulk { fill: var(--mp-bulk); } .mp-diagram .mp-p-drop { fill: var(--mp-bad); }
.mp-diagram .mp-mix-s { fill: var(--mp-small); } .mp-diagram .mp-mix-b { fill: var(--mp-bulk); } .mp-diagram .mp-mix-f { fill: var(--mp-warn); } .mp-diagram .mp-mix-bg { fill: var(--mp-rule); }
.mp-diagram .mp-t-small { fill: var(--mp-small); } .mp-diagram .mp-t-bulk { fill: var(--mp-bulk); }
.mp-diagram .mp-lname { font-size: 13px; font-weight: 650; }
.mp-diagram .mp-sm { font-size: 11.5px; }
.mp-diagram .mp-badge { font-size: 10.5px; font-weight: 650; fill: var(--mp-info); }
.mp-diagram .mp-tape-bg { fill: var(--mp-faint); stroke: var(--mp-rule); }
.mp-diagram .mp-tape-fly { fill: var(--mp-info); } .mp-diagram .mp-tape-wait { fill: var(--mp-warn); }
.mp-diagram .mp-tape-read { fill: var(--mp-good); } .mp-diagram .mp-tape-miss { fill: url(#mp-gap-hatch); }
.mp-diagram .mp-tape-ooo { fill: var(--mp-small); fill-opacity: .55; }
.mp-diagram .mp-tape-edge { stroke: var(--mp-ink); stroke-width: 1.4; }
.mp-diagram .mp-tape-limit { stroke: var(--mp-muted); stroke-width: 1.2; stroke-dasharray: 3 2; }
.mp-diagram .mp-gap-bg { fill: var(--mp-bad-bg); } .mp-diagram .mp-gap-ln { stroke: var(--mp-bad); stroke-width: 2; }
.mp-diagram .mp-ptr-ln { stroke: var(--mp-rule); }
.mp-diagram .mp-ptr-hold { fill-opacity: .4; } .mp-diagram .mp-ptr-queue { fill: var(--mp-warn); }
.mp-sw-fly { background: var(--mp-info); } .mp-sw-wait { background: var(--mp-warn); } .mp-sw-read { background: var(--mp-good); }
.mp-sw-gap { background: repeating-linear-gradient(45deg, var(--mp-bad) 0 2px, var(--mp-bad-bg) 2px 5px); }
.mp-sw-ooo { background: color-mix(in srgb, var(--mp-small) 55%, transparent); }
.mp-page select.mp-flow-select { width: min(400px, 100%); max-width: 100%; height: 30px; min-height: 30px; margin: 0; padding: 2px 8px; font: inherit; font-size: 12.5px;
	color: var(--mp-ink); background: var(--mp-panel); border: 1px solid var(--mp-rule); border-radius: 6px; box-shadow: none; }

.mp-lower { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 14px; }
.mp-chart { display: block; width: 100%; min-width: 420px; height: auto; }
.mp-chart text { font-family: var(--mp-mono); font-size: 10.5px; fill: var(--mp-muted); }
.mp-chart .mp-grid { stroke: var(--mp-rule); stroke-dasharray: 2 4; }
.mp-chart .mp-axis { stroke: var(--mp-muted); }
.mp-chart .mp-area { fill-opacity: .82; }
.mp-flows, .mp-events { list-style: none; margin: 0; padding: 0; }
.mp-flows-body { position: relative; height: 264px; }
.mp-flows-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--mp-muted); font-size: 12.8px; }
.mp-flow-idle { opacity: .45; }
.mp-legend-tight { padding: 6px 0 0; }
.mp-flows li, .mp-events li { margin: 0; list-style: none; }
.mp-flow { display: grid; grid-template-columns: 46px minmax(0, 1fr) 104px 104px 92px; align-items: center; gap: 8px; height: 33px; border-bottom: 1px solid var(--mp-faint); font-size: 12.8px; }
.mp-flow:last-child { border-bottom: 0; }
.mp-flow-head { height: 24px; color: var(--mp-muted); font-size: 11.5px; border-bottom: 1px solid var(--mp-faint); }
.mp-flow-head span:nth-child(3), .mp-flow-head span:nth-child(4) { text-align: right; }
.mp-chips { display: flex; gap: 3px; }
.mp-chip { font-size: 10.9px; font-weight: 650; border-radius: 4px; text-align: center; line-height: 17px; width: 21px; }
.mp-chip-small { color: var(--mp-small); background: var(--mp-small-bg); }
.mp-chip-bulk { color: var(--mp-bulk); background: var(--mp-bulk-bg); }
.mp-chip-failover { color: var(--mp-warn); background: var(--mp-warn-bg); }
.mp-chip-unknown { color: var(--mp-muted); background: var(--mp-faint); }
.mp-chip-none { visibility: hidden; }
.mp-dst { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: var(--mp-mono); font-size: 12.2px; }
.mp-rate { text-align: right; white-space: nowrap; }
.mp-rate .mp-n { display: inline-block; min-width: 4ch; text-align: right; }
.mp-rate .mp-u { display: inline-block; width: 6.4ch; color: var(--mp-muted); font-size: 11.2px; margin-left: 4px; text-align: left; }
.mp-splitc { display: flex; align-items: center; gap: 5px; }
.mp-split { flex: 1; height: 9px; border-radius: 3px; background: var(--mp-faint); display: flex; overflow: hidden; }
.mp-split i { display: block; height: 100%; width: 0; }
.mp-split .mp-cp { background: repeating-linear-gradient(45deg, var(--mp-small) 0 2px, var(--mp-small-bg) 2px 5px); }
.mp-xk { width: 2.4ch; font-size: 11.2px; color: var(--mp-muted); font-family: var(--mp-mono); }

.mp-detail-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-bottom: 8px; min-width: 0; }
.mp-detail-head h3 { margin: 0; white-space: nowrap; }
.mp-detail-sub { font-size: 12.5px; color: var(--mp-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1 1 200px; }
.mp-det-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px 22px; }
.mp-det-group h4 { margin: 6px 0 3px; padding: 0; border: 0; background: none; font-size: 11.8px; font-weight: 650; color: var(--mp-muted); letter-spacing: .03em; }
.mp-det-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "l m" "v v"; gap: 1px 8px; padding: 5px 0; border-bottom: 1px solid var(--mp-faint); font-size: 12.5px; min-width: 0; }
.mp-det-l { grid-area: l; color: var(--mp-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: help; }
.mp-det-v { grid-area: v; font-family: var(--mp-mono); font-variant-numeric: tabular-nums; font-size: 12.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mp-det-m { grid-area: m; align-self: center; width: 62px; }
.mp-tone-good { color: var(--mp-good); } .mp-tone-warn { color: var(--mp-warn); } .mp-tone-bad { color: var(--mp-bad); }
.mp-meter { display: block; height: 6px; border-radius: 3px; background: var(--mp-faint); overflow: hidden; }
.mp-meter i { display: block; height: 100%; width: 0; border-radius: 3px; transition: width .3s ease; }
.mp-m-good { background: var(--mp-good); } .mp-m-warn { background: var(--mp-warn); } .mp-m-bad { background: var(--mp-bad); } .mp-m-info { background: var(--mp-info); } .mp-m-idle { background: var(--mp-muted); }
.mp-range { position: relative; display: block; height: 8px; border-radius: 3px; background: var(--mp-faint); }
.mp-range i { position: absolute; top: 1px; height: 6px; border-radius: 3px; background: var(--mp-info); opacity: .45; }
.mp-range b { position: absolute; top: -1px; width: 2px; height: 10px; background: var(--mp-info); }

.mp-sections { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: start; }
.mp-section { background: var(--mp-panel); border: 1px solid var(--mp-rule); border-radius: 9px; padding: 0 15px; min-width: 0; }
.mp-section-title { font-size: 13.8px; font-weight: 650; padding: 10px 0; cursor: pointer; user-select: none; }
.mp-section-title small { font-weight: 400; color: var(--mp-muted); margin-left: 6px; }
.mp-section[open] .mp-section-title { border-bottom: 1px solid var(--mp-faint); }
.mp-section-body { padding: 4px 0 12px; }
.mp-params { display: grid; grid-template-columns: minmax(120px, .8fr) minmax(0, 1.2fr); gap: 0 12px; margin: 0; font-size: 12.5px; }
.mp-params dt, .mp-params dd { margin: 0; padding: 6px 0; border-bottom: 1px solid var(--mp-faint); }
.mp-params dt { color: var(--mp-muted); }
.mp-params dd { text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.mp-mode-table { width: auto; box-shadow: none; border-collapse: collapse; margin: 4px 0 8px; font-size: 12.8px; }
.mp-mode-table th, .mp-mode-table td { border-bottom: 1px solid var(--mp-faint); padding: 3px 14px 3px 0; text-align: left; }
.mp-events { font-size: 12.5px; }
.mp-events li { display: grid; grid-template-columns: 74px 42px minmax(0, 1fr); gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--mp-faint); }
.mp-events time { color: var(--mp-muted); font-family: var(--mp-mono); }
.mp-ev-good { color: var(--mp-good); } .mp-ev-warn { color: var(--mp-warn); } .mp-ev-bad { color: var(--mp-bad); } .mp-ev-info { color: var(--mp-info); }

.mp-leg-event { border: 1px solid var(--mp-bad); background: var(--mp-bad-bg); border-radius: 7px; margin-top: 10px; padding: 9px 11px; font-size: 12.2px; line-height: 1.45; overflow-wrap: anywhere; }
.mp-leg-event-transient { border-color: var(--mp-warn); background: var(--mp-warn-bg); }
.mp-event-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 650; }
.mp-event-badge { flex: none; border: 1px solid currentColor; border-radius: 3px; padding: 1px 5px; font-size: 10.9px; font-weight: 600; }
.mp-leg-event-transient .mp-event-badge { color: var(--mp-warn); }
.mp-leg-event-fault .mp-event-badge { color: var(--mp-bad); }
.mp-event-actions { display: flex; align-items: center; gap: 6px; }
.mp-event-close { appearance: none; width: 26px; height: 26px; min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 4px; background: transparent; box-shadow: none; color: var(--mp-muted); font-size: 17.6px; line-height: 1; cursor: pointer; }
.mp-event-close:hover { color: var(--mp-ink); }
.mp-event-message { font-family: var(--mp-mono); margin: 7px 0; }
.mp-event-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 14px; color: var(--mp-muted); }
.mp-event-grid strong { color: var(--mp-ink); font-weight: 600; }
.mp-event-hint { margin-top: 7px; }

.mp-hmi-wrap { background: var(--mp-hmi-bg); border: 1px solid var(--mp-hmi-line); border-radius: 11px; overflow-x: auto; overflow-y: hidden; }
.mp-hmi { display: block; width: 100%; min-width: 800px; height: auto; }
.mp-hmi text { font-family: var(--mp-mono); fill: var(--mp-hmi-ink); font-size: 11px; font-variant-numeric: tabular-nums; }
.mp-hmi .h-bg { fill: var(--mp-hmi-bg); }
.mp-hmi .h-gridline { fill: none; stroke: var(--mp-hmi-grid); stroke-width: 1; }
.mp-hmi .h-hd { font-size: 13px; font-weight: 700; letter-spacing: .18em; }
.mp-hmi .h-dim { fill: var(--mp-hmi-dim); } .mp-hmi .h-led { fill: var(--mp-hmi-led); } .mp-hmi .h-ghost { fill: var(--mp-hmi-ghost); }
.mp-hmi .h-big { font-size: 21px; font-weight: 600; } .mp-hmi .h-mid { font-size: 14px; font-weight: 600; } .mp-hmi .h-sm { font-size: 9.5px; } .mp-hmi .h-clock { font-size: 15px; }
.mp-hmi .h-rule { stroke: var(--mp-hmi-line); }
.mp-hmi .h-panel { fill: var(--mp-hmi-panel); stroke: var(--mp-hmi-line); }
.mp-hmi .h-meter { fill: #050b0f; stroke: var(--mp-hmi-line); }
.mp-hmi .h-co { fill: none; stroke: var(--mp-hmi-casing); stroke-width: 22; stroke-linecap: round; }
.mp-hmi .h-ci { fill: none; stroke: var(--mp-hmi-core); stroke-width: 17; stroke-linecap: round; }
.mp-hmi .h-uco { fill: none; stroke: var(--mp-hmi-casing); stroke-width: 9; stroke-linecap: round; }
.mp-hmi .h-uci { fill: none; stroke: var(--mp-hmi-core); stroke-width: 6; stroke-linecap: round; }
.mp-hmi .h-co-warn { stroke: #5a4520; } .mp-hmi .h-co-bad { stroke: #5a2622; }
.mp-hmi .h-fluid { fill: none; stroke-width: 7; stroke-dasharray: 10 12; }
.mp-hmi .h-ufluid { fill: none; stroke-width: 2.4; stroke-dasharray: 3 7; }
.mp-hmi .h-fl-small { stroke: var(--mp-hmi-small); } .mp-hmi .h-fl-bulk { stroke: var(--mp-hmi-bulk); } .mp-hmi .h-fl-warn { stroke: var(--mp-hmi-warn); }
.mp-hmi .h-valve { stroke: var(--mp-hmi-core); stroke-width: 1.5; }
.mp-hmi .h-vbar { stroke: var(--mp-hmi-bad); stroke-width: 4; stroke-linecap: round; }
.mp-hmi .h-good { fill: var(--mp-hmi-good); } .mp-hmi .h-warn { fill: var(--mp-hmi-warn); } .mp-hmi .h-bad { fill: var(--mp-hmi-bad); } .mp-hmi .h-idle { fill: var(--mp-hmi-idle); }
.mp-hmi .h-t-good { fill: var(--mp-hmi-good); } .mp-hmi .h-t-warn { fill: var(--mp-hmi-warn); } .mp-hmi .h-t-bad { fill: var(--mp-hmi-bad); } .mp-hmi .h-t-idle { fill: var(--mp-hmi-dim); } .mp-hmi .h-t-info { fill: var(--mp-hmi-led); }
.mp-hmi .h-arc-t { fill: none; stroke: #1a2733; stroke-width: 4; stroke-linecap: round; }
.mp-hmi .h-arc-v { fill: none; stroke: var(--mp-hmi-led); stroke-width: 4; stroke-linecap: round; }
.mp-hmi .h-needle { stroke: var(--mp-hmi-ink); stroke-width: 1.6; stroke-linecap: round; }
.mp-hmi .h-seg-off { fill: #14212b; } .mp-hmi .h-seg-on { fill: var(--mp-hmi-led); } .mp-hmi .h-seg-hot { fill: var(--mp-hmi-bulk); }
.mp-hmi .h-tank { fill: #050b0f; stroke: var(--mp-hmi-line); }
.mp-hmi .h-tank-f { fill: var(--mp-hmi-small); fill-opacity: .75; }
.mp-hmi .h-press { stroke: var(--mp-hmi-bad); stroke-width: 1.2; stroke-dasharray: 3 3; }
.mp-hmi .h-hit { fill: transparent; cursor: pointer; }
.mp-hmi .h-hit-g:focus { outline: none; }
.mp-hmi .h-hit-g.mp-sel .h-hit { fill: var(--mp-hmi-led); fill-opacity: .05; stroke: var(--mp-hmi-line); stroke-width: 1; }
.mp-hmi .h-hit-g:focus-visible .h-hit { stroke: var(--mp-hmi-led); stroke-width: 1.5; }
.mp-hmi .h-blink { animation: mp-blink 1s steps(2, start) infinite; }
@keyframes mp-blink { to { opacity: .2; } }

.mp-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.mp-kpi { padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-height: 92px; }
.mp-kpi-l { font-size: 12.5px; color: var(--mp-muted); }
.mp-kpi-v { display: flex; align-items: baseline; gap: 5px; white-space: nowrap; }
.mp-kpi-v .mp-n { font-size: 21.6px; font-weight: 600; display: inline-block; min-width: 4ch; text-align: right; }
.mp-kpi-v .mp-u { font-size: 12.5px; color: var(--mp-muted); }
.mp-kpi-s { font-size: 11.8px; color: var(--mp-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mp-kpi svg { display: block; width: 100%; height: 24px; margin-top: auto; }
.mp-kpi .mp-sa { fill: var(--mp-info); fill-opacity: .16; } .mp-kpi .mp-sl { fill: none; stroke: var(--mp-info); stroke-width: 1.5; }
.mp-mixbar { display: flex; height: 6px; border-radius: 3px; overflow: hidden; background: var(--mp-faint); margin-top: auto; }
.mp-mixbar i { display: block; height: 100%; }
.mp-mixbar .mp-ms { background: var(--mp-small); } .mp-mixbar .mp-mb { background: var(--mp-bulk); } .mp-mixbar .mp-mf { background: var(--mp-warn); }
.mp-dots { display: flex; gap: 8px; margin-top: auto; flex-wrap: wrap; }
.mp-dots span { display: inline-flex; align-items: center; gap: 4px; font-size: 11.8px; color: var(--mp-muted); white-space: nowrap; }
.mp-dots i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.mp-d-good { background: var(--mp-good); } .mp-d-warn { background: var(--mp-warn); } .mp-d-bad { background: var(--mp-bad); } .mp-d-idle { background: var(--mp-muted); }
.mp-flowmap { position: relative; }
.mp-sankey .mp-fl-dst { font-family: var(--mp-mono); font-size: 11.5px; }
.mp-sankey .mp-fl-rate { font-size: 11px; }
.mp-sankey .mp-fn-small { fill: var(--mp-small); } .mp-sankey .mp-fn-bulk { fill: var(--mp-bulk); } .mp-sankey .mp-fn-rest { fill: var(--mp-l2); } .mp-sankey .mp-fn-failover { fill: var(--mp-warn); }
.mp-sankey .mp-band { stroke: none; }
.mp-sankey .mp-band-bulk { fill: var(--mp-bulk); fill-opacity: .34; }
.mp-sankey .mp-band-failover { fill: var(--mp-warn); fill-opacity: .34; }
.mp-sankey .mp-band-rest { fill: var(--mp-l2); fill-opacity: .25; }
.mp-sankey .mp-band-small { fill-opacity: .85; }
.mp-sankey .mp-band:hover { fill-opacity: .62; }
.mp-sankey .mp-hatch-bg { fill: var(--mp-small-bg); } .mp-sankey .mp-hatch-ln { stroke: var(--mp-small); stroke-width: 1.6; }
.mp-sankey .mp-lnode-off { fill: none; stroke: var(--mp-muted); stroke-dasharray: 3 3; }
.mp-sankey .mp-sp-a { fill-opacity: .18; } .mp-sankey .mp-sp-l { fill: none; stroke-width: 1.4; }
.mp-sankey .mp-sp-rtt { fill: none; stroke: var(--mp-muted); stroke-width: 1.3; }
.mp-sankey .mp-hs-good { fill: var(--mp-good); fill-opacity: .55; } .mp-sankey .mp-hs-warn { fill: var(--mp-warn); } .mp-sankey .mp-hs-bad { fill: var(--mp-bad); } .mp-sankey .mp-hs-idle { fill: var(--mp-rule); }
.mp-tip { position: absolute; z-index: 3; pointer-events: none; background: var(--mp-ink); color: var(--mp-panel); font-size: 12.2px; line-height: 1.4; padding: 6px 9px; border-radius: 6px; white-space: pre; max-width: 360px; }

@media (prefers-reduced-motion: reduce) { .mp-hmi .h-blink { animation: none; } .mp-meter i { transition: none; } }
@media (max-width: 1100px) { .mp-det-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .mp-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 900px) { .mp-lower, .mp-sections { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 640px) {
	.mp-toolbar, .mp-controls { align-items: stretch; flex-direction: column; }
	.mp-selector select { width: 100%; min-width: 0; }
	.mp-det-grid { grid-template-columns: minmax(0, 1fr); }
	.mp-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.mp-flow { grid-template-columns: 46px minmax(0, 1fr) 100px; }
	.mp-flow > :nth-child(4), .mp-flow > :nth-child(5) { display: none; }
	.mp-event-grid { grid-template-columns: minmax(0, 1fr); }
}
`;

/* ---------- formatting ---------- */

function number(value) {
	value = Number(value);
	return Number.isFinite(value) ? value : 0;
}

function clamp(value, low, high) {
	return Math.max(low, Math.min(high, value));
}

function pad2(value) {
	return String(value).padStart(2, '0');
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

// Speeds come in bytes per second and show in bits per second, like the
// small flow rate and the bandwidth of the legs.
function rateParts(bytesPerSecond) {
	let value = Math.max(0, number(bytesPerSecond)) * 8;
	const units = [ 'bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s', 'Tbit/s' ];
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit++;
	}
	const digits = unit === 0 || value >= 100 ? 0 : (value >= 10 ? 1 : 2);
	return [ value.toFixed(digits), units[unit] ];
}

function formatRate(bytesPerSecond) {
	return rateParts(bytesPerSecond).join(' ');
}

function formatRemote(sender, value, stale) {
	if (!sender?.available)
		return _('Unavailable');
	if (stale || sender.stale)
		return _('%s (stale)').format(value);
	return value;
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

function formatSeconds(milliseconds) {
	const seconds = Math.max(0, number(milliseconds)) / 1000;
	if (seconds >= 600)
		return formatAge(seconds);
	return (seconds < 10 ? seconds.toFixed(1) : seconds.toFixed(0)) + ' s';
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

function shortPercent(value) {
	return value == null ? '-' : (value < 10 ? value.toFixed(1) : value.toFixed(0));
}

function formatTime(value) {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

function formatClock(milliseconds) {
	const date = new Date(milliseconds);
	return Number.isNaN(date.getTime()) ? '--:--:--' : '%s:%s:%s'.format(pad2(date.getHours()), pad2(date.getMinutes()), pad2(date.getSeconds()));
}

function displayTag(tag) {
	return String(tag || '').replace(/^cfg-/, '').replace(/-out$/, '') || '-';
}

function tail(text, length) {
	text = String(text);
	return text.length > length ? '…' + text.slice(-(length - 1)) : text;
}

// The width of text in narrow characters; CJK characters count twice.
function textUnits(text) {
	text = String(text);
	let width = 0;
	for (let i = 0; i < text.length; i++)
		width += text.charCodeAt(i) > 0x2e80 ? 2 : 1;
	return width;
}

// Cuts text to about `units` narrow characters; CJK characters count twice.
function clip(text, units) {
	text = String(text);
	let width = 0;
	for (let i = 0; i < text.length; i++) {
		width += text.charCodeAt(i) > 0x2e80 ? 2 : 1;
		if (width > units)
			return text.slice(0, i) + '…';
	}
	return text;
}

function niceCeiling(value) {
	value = Math.max(number(value), 1);
	const power = Math.pow(10, Math.floor(Math.log10(value)));
	for (const step of [ 1, 2, 2.5, 5, 10 ])
		if (value <= step * power)
			return step * power;
	return 10 * power;
}

function reducedMotion() {
	try {
		return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
	} catch (error) {
		return false;
	}
}

/* ---------- DOM ---------- */

function h(tag, attrs, children) {
	const node = document.createElement(tag);
	for (const key in attrs || {}) {
		const value = attrs[key];
		if (value == null || value === false)
			continue;
		if (typeof value === 'function')
			node.addEventListener(key, value);
		else
			node.setAttribute(key, value === true ? '' : String(value));
	}
	append(node, children);
	return node;
}

function append(node, children) {
	if (children == null)
		return;
	for (const child of Array.isArray(children) ? children : [ children ]) {
		if (child == null || child === '')
			continue;
		node.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
	}
}

function svg(tag, attrs, parent) {
	const node = document.createElementNS(SVGNS, tag);
	for (const key in attrs || {}) {
		if (attrs[key] == null)
			continue;
		if (key === 'text')
			node.textContent = String(attrs[key]);
		else
			node.setAttribute(key, String(attrs[key]));
	}
	if (parent)
		parent.appendChild(node);
	return node;
}

function setText(node, text) {
	text = String(text);
	if (node.textContent !== text)
		node.textContent = text;
}

function setAttr(node, name, value) {
	value = String(value);
	if (node.getAttribute(name) !== value)
		node.setAttribute(name, value);
}

function setWidth(node, fraction) {
	const width = (clamp(number(fraction), 0, 1) * 100).toFixed(1) + '%';
	if (node.style.width !== width)
		node.style.width = width;
}

function toggleClass(node, name, on) {
	if (node.classList.contains(name) !== !!on)
		node.classList.toggle(name, !!on);
}

function legColor(id) {
	return 'l' + (Math.max(0, id) % legColors);
}

// A pressable SVG group: a click or Enter/Space selects the leg.
function pressable(node, action) {
	node.addEventListener('click', action);
	node.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			action();
		}
	});
}

function rateText(parent, xEnd, y, size) {
	return {
		n: svg('text', { x: xEnd, y: y, 'text-anchor': 'end', 'class': 'mp-num mp-live ' + (size || 'mp-mid') }, parent),
		u: svg('text', { x: xEnd + 4, y: y, 'class': 'mp-unit' }, parent)
	};
}

function setRate(target, bytesPerSecond) {
	const parts = rateParts(bytesPerSecond);
	setText(target.n, parts[0]);
	setText(target.u, parts[1]);
}

/* ---------- labels ---------- */

function modeLabel(mode) {
	return { all: _('All flows'), small: _('Small flows only'), backup: _('Backup only') }[mode] || _('All flows');
}

function modeShort(mode) {
	return { all: _('All'), small: _('Small'), backup: _('Backup') }[mode] || _('All');
}

// A leg's traffic since sing-box started: the application data, and every
// byte Multipath sent and received (wire_cumulative, newer kernels).
function dataHelp() {
	return _('Application data on this leg since sing-box started: TCP data on its streams and as datagrams, and relayed UDP, copies and error-correction parity included.');
}

function wireHelp() {
	return _('Every byte Multipath sent and received on this leg since sing-box started: the data, hellos, frame headers, control frames, feedback, health checks and datagram headers. The node protocol (such as Hysteria2) adds its own encryption and headers on top.');
}

function dataTotal(leg) {
	return _('Data ↓%s ↑%s').format(formatBytes(leg.cumRx), formatBytes(leg.cumTx));
}

function wireTotal(leg) {
	return leg.wireRx == null ? '' : _('All ↓%s ↑%s').format(formatBytes(leg.wireRx), formatBytes(leg.wireTx));
}

function modeSummary(leg) {
	return leg.uploadMode === leg.downloadMode ? modeLabel(leg.downloadMode) :
		'↑%s ↓%s'.format(modeShort(leg.uploadMode), modeShort(leg.downloadMode));
}

function flowStateLabel(state) {
	return { small: _('Small'), bulk: _('Bulk'), failover: _('Failover'), unknown: _('Unknown') }[state] || _('Unknown');
}

function flowStateLetter(state) {
	return { small: _('S'), bulk: _('B'), failover: _('F') }[state] || '?';
}

// unavailable_count and the outage times follow the TCP health checks.
function recoveryOutageCause() {
	return _('TCP reply missing');
}

function recoveryOutages(health) {
	if (health.unavailable_count == null)
		return '-';
	const count = number(health.unavailable_count);
	if (!count || number(health.last_unavailable_age_ms) < 0)
		return String(count);
	const cause = recoveryOutageCause();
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

function bulkDescription(activation) {
	if (!activation)
		return '-';
	const reasons = {
		throughput: _('Faster than the small flow rate'),
		queue: _('Backlogged on its legs')
	};
	let description = reasons[activation.reason] || activation.reason;
	if (activation.reason === 'queue')
		description += ' · ' + formatBytes(activation.backlog_bytes);
	return description + ' · ' + formatTime(activation.at);
}

function stateCounts(states) {
	return Object.entries(states || {}).filter(([key, count]) => count > 0)
		.map(([key, count]) => flowStateLabel(key) + ' ' + count).join(' · ') || _('No active connections');
}

function copyShare(copy, total) {
	return '%s (%s)'.format(formatBytes(copy), formatPercent(copy, total));
}

function protocolShort(value) {
	value = number(value);
	return value > 0 ? 'v' + value : (value < 0 ? _('Mismatch') : '-');
}

function serverProtocol(value) {
	value = number(value);
	if (value < 0)
		return _('Version mismatch: client and server need the same version');
	return value ? 'v%d'.format(value) : _('Known after the first connection');
}

/* ---------- leg events ---------- */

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
		hello_rejected: _('Handshake rejected'),
		replay_timeout: _('Leg stalled'),
		timeout: _('Timeout'),
		transport_error: _('Transport error')
	};
	return categories[category] || category || _('Unknown');
}

function legEventStageLabel(stage) {
	const stages = {
		secondary_dial: _('Joining: dial'),
		secondary_handshake: _('Joining: handshake'),
		secondary_attach: _('Joining: attach'),
		dial: _('Dial'),
		handshake_response: _('First handshake reply'),
		read_data: _('Data read'),
		write_data: _('Data write'),
		write_control: _('Control write'),
		replay_timeout: _('Stall check')
	};
	return stages[stage] || stage || _('Unknown');
}

function legEventHint(category, message) {
	message = String(message || '').toLowerCase();
	if (category === 'peer_closed')
		return _('The other end closed this leg, as it does when a short connection ends. A count that keeps rising while traffic stalls points at the leg\'s node.');
	if (category === 'hello_rejected' && message.indexOf('no such session') >= 0)
		return _('This leg reached the server after its connection had ended. Legs join a connection after it starts, so a short connection can end first.');
	if (category === 'hello_rejected' && message.indexOf('authentication failed') >= 0)
		return _('The server rejected the pre-shared key. This node and the server inbound need the same key, and their clocks need to agree within two minutes.');
	if (category === 'hello_rejected' && message.indexOf('protocol version') >= 0)
		return _('The two ends run different Multipath protocol versions. Client and server need the same version, v17.');
	if (category === 'hello_rejected' && message.indexOf('parameters mismatch') >= 0)
		return _('The server holds this connection with other parameters, as after a settings change while connections were open. New connections use the new parameters.');
	if (category === 'hello_rejected')
		return _('The server rejected this leg in the handshake; the message above gives its reason.');
	if (category === 'replay_timeout')
		return _('Data of a connection on this leg went unacknowledged too long. The connection dropped the leg, resent the data on its other legs and dials the leg again.');
	if (category === 'timeout')
		return _('Dialing or the handshake took too long. The leg is dialed again after a growing delay; connections continue on the other legs.');
	return _('Reading or writing on this leg failed. The stage and destination below show where.');
}

function legEventIsHarmless(leg, category) {
	// Use explicit provenance, never infer an endpoint failure from EOF/reset.
	if (leg.last_error_source === 'local_endpoint' || leg.last_error_source === 'remote_endpoint')
		return true;
	if (Object.prototype.hasOwnProperty.call(leg, 'last_error_harmless'))
		return !!leg.last_error_harmless;
	const message = String(leg.last_error || '').toLowerCase();
	return message === 'eof' || (category === 'hello_rejected' &&
		(message.indexOf('no such session') >= 0 || message.indexOf('leg already attached') >= 0));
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
		local_endpoint: _('Application on this side'),
		remote_endpoint: _('Application on the other side')
	};
	return sources[source] || _('Unknown');
}

function storageGet(key) {
	try {
		return window.localStorage.getItem(key);
	} catch (error) {
		return null;
	}
}

function storageSet(key, value) {
	try {
		window.localStorage.setItem(key, value);
	} catch (error) {
		/* Storage can be unavailable in private browsing. */
	}
}

function legEventStorageKey(nodeTag, leg) {
	return dismissedEventPrefix + encodeURIComponent(String(nodeTag || '-') + ':' + String(leg.id) + ':' + String(leg.tag || '-'));
}

function visibleLegEvent(nodeTag, leg) {
	if (!leg.last_error)
		return false;
	const category = legEventCategory(leg.last_error_category, leg.last_error);
	return !legEventIsHarmless(leg, category) && storageGet(legEventStorageKey(nodeTag, leg)) !== legEventSignature(leg);
}

function renderLegEvent(nodeTag, leg, dismissed) {
	const category = legEventCategory(leg.last_error_category, leg.last_error),
	      hasTransientFlag = Object.prototype.hasOwnProperty.call(leg, 'last_error_transient'),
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
	      ];
	return h('div', { 'class': 'mp-leg-event mp-leg-event-' + (transient ? 'transient' : 'fault') }, [
		h('div', { 'class': 'mp-event-header' }, [
			h('span', {}, _('Latest leg event')),
			h('div', { 'class': 'mp-event-actions' }, [
				h('span', { 'class': 'mp-event-badge' }, transient ? _('Transient') : _('Fault')),
				h('button', {
					'class': 'mp-event-close',
					'type': 'button',
					'title': _('Hide until the next event'),
					'aria-label': _('Hide until the next event'),
					'click': () => {
						storageSet(legEventStorageKey(nodeTag, leg), legEventSignature(leg));
						dismissed();
					}
				}, '×')
			])
		]),
		h('div', { 'class': 'mp-event-message' }, leg.last_error),
		h('div', { 'class': 'mp-event-grid' }, details.map((detail) => h('span', {}, [ detail[0] + ': ', h('strong', {}, detail[1]) ]))),
		h('div', { 'class': 'mp-event-hint' }, legEventHint(category, leg.last_error)),
		h('div', { 'class': 'mp-event-hint' }, _('Shows events of the leg itself; closures by the applications at either end only add to the count. The destination is the connection the event happened on.'))
	]);
}

/* ---------- model ---------- */

function flowModel(flow) {
	const current = flow.current || {}, legs = Array.isArray(flow.legs) ? flow.legs : [],
	      present = Array.isArray(flow.legs_present) ? flow.legs_present : [];
	return {
		id: flow.session_id || '',
		destination: flow.destination || '-',
		age: number(flow.age_seconds),
		up: flow.upload_state || 'unknown',
		down: flow.download_state || 'unknown',
		rx: number(current.rx_bytes_per_second),
		tx: number(current.tx_bytes_per_second),
		total: number(flow.cumulative?.rx_bytes) + number(flow.cumulative?.tx_bytes),
		bulkExits: number(flow.bulk_exits),
		legs: legs.map((rate, index) => ({ rx: number(rate?.rx_bytes_per_second), tx: number(rate?.tx_bytes_per_second), present: !!present[index] })),
		send: flow.send ? sendModel(flow.send) : null,
		receive: flow.receive ? receiveModel(flow.receive) : null
	};
}

// This end's send buffer of a connection and each leg's pointer into it.
function sendModel(raw) {
	const legs = Array.isArray(raw.legs) ? raw.legs : [], datagram = raw.datagram, repairs = raw.repairs || {};
	return {
		buffered: number(raw.buffered_bytes), unsent: number(raw.unsent_bytes), inflight: number(raw.inflight_bytes),
		window: number(raw.window_bytes), unsentLimit: number(raw.unsent_limit_bytes), headWait: number(raw.head_wait_ms),
		legs: legs.map((leg) => ({
			present: !!leg?.present, lag: number(leg?.lag_bytes), queued: Math.max(0, number(leg?.queued_bytes)), inflight: number(leg?.inflight_bytes),
			pipeline: number(leg?.pipeline_bytes), delivery: number(leg?.delivery_ms), datagram: !!leg?.datagram, backup: !!leg?.backup
		})),
		datagram: datagram ? { pieces: number(datagram.pieces), bytes: number(datagram.bytes), srtt: number(datagram.srtt_ms), rto: number(datagram.rto_ms) } : null,
		repairs: { fallback: number(repairs.fallback_bytes), datagram: number(repairs.datagram_repairs), stream: number(repairs.datagram_stream_bytes), copies: number(repairs.copy_bytes) }
	};
}

// This end's receive buffer of a connection and what arrived on each leg.
function receiveModel(raw) {
	const legs = Array.isArray(raw.legs) ? raw.legs : [];
	return {
		readable: number(raw.readable_bytes), ooo: number(raw.out_of_order_bytes), gap: number(raw.gap_bytes),
		window: number(raw.window_bytes), hole: number(raw.hole_ms),
		legs: legs.map((leg) => ({ present: !!leg?.present, lag: number(leg?.lag_bytes), idle: leg?.idle_ms == null ? -1 : number(leg.idle_ms) }))
	};
}

// Health and traffic of one leg. A leg in its stability period after an
// outage replies again but is not yet in the usable mask: it is observing.
function legModel(id, raw, path, recovery, bulk, stale, timeout) {
	const leg = raw || { id: id }, current = leg.current || {}, p = path || {},
	      rx = number(current.rx_bytes_per_second), tx = number(current.tx_bytes_per_second),
	      bulkRx = Math.min(rx, number(bulk.rx[id])), bulkTx = Math.min(tx, number(bulk.tx[id])),
	      inMask = (number(recovery.tcp_mask) & (1 << id)) !== 0,
	      replyAge = number(p.tcp_reply_age_ms);
	let status;
	if (stale)
		status = 'offline';
	else if (!raw)
		status = 'absent';
	else if (path && p.healthy === false)
		status = 'unavailable';
	else if (path && recovery.tcp_mask != null && !inMask)
		status = 'observing';
	else if (path && replyAge > Math.max(2500, timeout / 2) && replyAge < timeout)
		status = 'late';
	else
		status = leg.state || 'idle';
	return {
		id: id, raw: leg, present: !!raw, path: p, hasPath: !!path, tag: leg.tag || '', type: leg.type || '',
		status: status, inMask: inMask,
		rx: rx, tx: tx, bulkRx: bulkRx, bulkTx: bulkTx, smallRx: rx - bulkRx, smallTx: tx - bulkTx,
		rtt: number(p.udp_rtt_us) > 0 ? number(p.udp_rtt_us) / 1000 : (number(leg.rtt_ewma_ms) > 0 ? number(leg.rtt_ewma_ms) : null),
		loss: number(p.udp_probes) > 0 && number(p.udp_probes_recent) > 0 ? number(p.udp_probes_recent_lost) * 100 / number(p.udp_probes_recent) : null,
		peakRx: number(leg.peak?.rx_bytes_per_second), peakTx: number(leg.peak?.tx_bytes_per_second),
		cumRx: number(leg.cumulative?.rx_bytes), cumTx: number(leg.cumulative?.tx_bytes),
		wireRx: leg.wire_cumulative ? number(leg.wire_cumulative.rx_bytes) : null, wireTx: number(leg.wire_cumulative?.tx_bytes),
		connections: number(leg.connections),
		uploadMode: leg.upload_mode || 'all', downloadMode: leg.download_mode || 'all',
		datagramRTT: number(p.datagram_srtt_ms) > 0 ? number(p.datagram_srtt_ms) : null, datagramLoss: datagramLoss(p), fecRole: null
	};
}

// One-way loss of this router's datagrams on a leg, in percent: from their
// acknowledgements, else estimated from the UDP checks; null while unknown.
function datagramLoss(p) {
	for (const [ key, source ] of [ [ 'datagram_loss_out_pct', 'ack' ], [ 'datagram_loss_probe_pct', 'check' ] ])
		if (p[key] != null && number(p[key]) >= 0)
			return { percent: number(p[key]), source: source };
	return null;
}

// Error correction of this router's uploads (small_flow_fec), by the rule
// the kernel applies to each batch (fecPlanLocked): the data shards go on
// the leg with the shortest datagram round trip among those whose UDP the
// health check allows and that carry small flows (unmeasured: the UDP
// check's round trip, else 200 ms; the lower id on a tie); every other one
// takes parity, a batch's worth without loss and more with it, and a leg
// losing more than 60% one shard per batch. Shown once this router sent
// parity.
function fecPlan(legs, recovery, datagrams) {
	if (!datagrams || number(datagrams.parity_bytes) <= 0)
		return null;
	const udp = number(recovery.udp_mask), usable = legs.filter((leg) => leg.present && (udp & (1 << leg.id)) !== 0),
	      carrying = usable.filter((leg) => leg.uploadMode !== 'backup'),
	      candidates = carrying.length ? carrying : usable,
	      rtt = (leg) => leg.datagramRTT || (number(leg.path.udp_rtt_us) > 0 ? number(leg.path.udp_rtt_us) / 1000 : 200);
	let data = null;
	for (const leg of candidates)
		if (data == null || rtt(leg) < rtt(data))
			data = leg;
	if (data == null)
		return null;
	for (const leg of candidates) {
		const loss = leg.datagramLoss ? leg.datagramLoss.percent : 0;
		leg.fecRole = leg === data ? (loss >= 0.5 && loss <= 60 ? 'data-parity' : 'data') : (loss > 60 ? 'parity-one' : 'parity');
	}
	return { data: data.id, parity: candidates.filter((leg) => leg !== data).map((leg) => leg.id) };
}

function fecRoleLabel(role) {
	return { data: _('data shards'), 'data-parity': _('data shards, parity as its loss needs'), parity: _('parity shards'),
		'parity-one': _('one parity shard per batch') }[role] || '-';
}

function buildModel(doc, stale) {
	const node = doc.node, logical = node.logical || {}, recovery = node.recovery || {},
	      paths = Array.isArray(recovery.paths) ? recovery.paths : [],
	      raw = Array.isArray(node.legs) ? node.legs : [],
	      ids = [ 0, 1 ];
	raw.forEach((leg) => {
		if (Number.isInteger(leg?.id) && leg.id > 1 && ids.indexOf(leg.id) < 0)
			ids.push(leg.id);
	});
	ids.sort((a, b) => a - b);
	const flows = (Array.isArray(logical.top_flows) ? logical.top_flows : []).map(flowModel),
	      bulk = { rx: [], tx: [] };
	for (const flow of flows) {
		flow.legs.forEach((rate, index) => {
			if (flow.down === 'bulk')
				bulk.rx[index] = number(bulk.rx[index]) + rate.rx;
			if (flow.up === 'bulk')
				bulk.tx[index] = number(bulk.tx[index]) + rate.tx;
		});
	}
	const timeout = number(recovery.failover_timeout_ms) || 5000,
	      legs = ids.map((id) => legModel(id, raw.find((leg) => leg?.id === id), paths[id], recovery, bulk, stale, timeout)),
	      current = logical.current || {},
	      rx = number(current.rx_bytes_per_second), tx = number(current.tx_bytes_per_second),
	      bulkRx = Math.min(rx, flows.filter((flow) => flow.down === 'bulk').reduce((sum, flow) => sum + flow.rx, 0)),
	      bulkTx = Math.min(tx, flows.filter((flow) => flow.up === 'bulk').reduce((sum, flow) => sum + flow.tx, 0)),
	      legTotal = legs.reduce((sum, leg) => [ sum[0] + leg.cumTx, sum[1] + leg.cumRx ], [ 0, 0 ]),
	      copies = logical.copy_cumulative || {};
	return {
		tag: node.tag, server: node.aggregation_server || '-', node: node, logical: logical, recovery: recovery,
		timeout: timeout, stale: stale, legs: legs, flows: flows, fec: fecPlan(legs, recovery, logical.datagrams),
		generatedAt: Date.parse(doc.generated_at) || 0, startedAt: Date.parse(doc.process_started_at) || 0,
		agg: {
			rx: rx, tx: tx, bulkRx: bulkRx, bulkTx: bulkTx, smallRx: rx - bulkRx, smallTx: tx - bulkTx,
			connections: number(logical.connections), down: logical.download_states || {}, up: logical.upload_states || {},
			udp: logical.udp || {},
			copyRx: legTotal[1] > 0 ? number(copies.rx_bytes) * 100 / legTotal[1] : null,
			copyTx: legTotal[0] > 0 ? number(copies.tx_bytes) * 100 / legTotal[0] : null,
			legTotal: legTotal
		}
	};
}

// The state of the whole node, next to the page title.
function nodeLook(state, stale) {
	if (stale)
		return [ _('Offline'), 'bad' ];
	return {
		small: [ _('Small flows'), 'good' ],
		bulk: [ _('Bulk flows'), 'good' ],
		failover: [ _('Failover active'), 'warn' ],
		unavailable: [ _('Unavailable'), 'bad' ],
		idle: [ _('Idle'), 'idle' ]
	}[state] || [ state || _('Unknown'), 'idle' ];
}

function legLook(leg) {
	const p = leg.path;
	switch (leg.status) {
	case 'carrying':
		return [ _('Carrying traffic'), 'good' ];
	case 'standby':
		return [ _('Standby'), 'idle' ];
	case 'on_demand':
		return [ _('Connects when needed'), 'idle' ];
	case 'idle':
		return [ _('Idle'), 'idle' ];
	case 'unavailable':
		return [ number(p.last_outage_ms) > 0 ? _('Unavailable %s').format(formatSeconds(p.last_outage_ms)) : _('Unavailable'), 'bad' ];
	case 'observing':
		return [ number(p.stable_ms) > 0 ? _('Observing %s').format(formatSeconds(p.stable_ms)) : _('Observing'), 'warn' ];
	case 'late':
		return [ _('Reply late %s').format(formatSeconds(p.tcp_reply_age_ms)), 'warn' ];
	case 'offline':
		return [ _('Offline'), 'bad' ];
	case 'absent':
		return [ _('No data'), 'idle' ];
	}
	return [ leg.status || _('Unknown'), 'idle' ];
}

function tcpLook(leg) {
	if (!leg.hasPath || leg.status === 'offline')
		return 'idle';
	if (leg.path.healthy === false)
		return 'bad';
	return leg.status === 'observing' || leg.status === 'late' ? 'warn' : 'good';
}

function udpLook(leg) {
	if (!leg.hasPath || leg.status === 'offline' || leg.path.udp_capable === false)
		return 'idle';
	return leg.path.udp_healthy ? 'good' : 'bad';
}

// The UDP side of a leg in a few words; empty while nothing is known.
function udpState(leg) {
	if (!leg.hasPath || leg.status === 'offline')
		return '';
	if (leg.path.udp_capable === false)
		return _('TCP only');
	return leg.path.udp_healthy ? _('UDP healthy') : _('UDP unavailable');
}

function healthSample(leg) {
	return { carrying: 'good', standby: 'good', idle: 'good', on_demand: 'idle', absent: 'idle', offline: 'idle',
		observing: 'warn', late: 'warn', unavailable: 'bad' }[leg.status] || 'idle';
}

/* ---------- history kept by the page ---------- */

function pushRing(ring, value, length) {
	ring.push(value);
	if (ring.length > length)
		ring.splice(0, ring.length - length);
}

// Values of a leg ring aligned with the newest `length` samples.
function aligned(ring, length, index) {
	const value = ring[ring.length - length + index];
	return value == null ? 0 : value;
}

const flowLinger = 5000;

function History() {
	this.flows = new Map();
	this.agg = { rx: [], tx: [] };
	this.legs = {};
	this.events = [];
	this.previous = null;
	this.errors = {};
	this.generated = 0;
}

History.prototype.leg = function(id) {
	return this.legs[id] || (this.legs[id] = { rx: [], tx: [], rtt: [], health: [] });
};

History.prototype.add = function(at, level, leg, text) {
	this.events.push({ at: at, level: level, leg: leg, text: text });
	this.events.sort((a, b) => b.at - a.at);
	if (this.events.length > 50)
		this.events.length = 50;
};

History.prototype.push = function(model) {
	if (model.stale || !model.generatedAt || model.generatedAt === this.generated)
		return;
	this.generated = model.generatedAt;
	pushRing(this.agg.rx, model.agg.rx, historyLength);
	pushRing(this.agg.tx, model.agg.tx, historyLength);
	for (const leg of model.legs) {
		const ring = this.leg(leg.id);
		pushRing(ring.rx, leg.rx, historyLength);
		pushRing(ring.tx, leg.tx, historyLength);
		pushRing(ring.rtt, leg.rtt, historyLength);
		pushRing(ring.health, healthSample(leg), healthLength);
	}
	this.trackFlows(model);
	this.detect(model);
};

// Flows of the latest samples, by key, with the time they last moved data.
History.prototype.trackFlows = function(model) {
	const now = model.generatedAt;
	for (const flow of model.flows) {
		const key = flow.id || flow.destination, known = this.flows.get(key);
		this.flows.set(key, { flow: flow, active: flow.rx + flow.tx > 0 || !known ? now : known.active });
	}
	for (const [ key, entry ] of this.flows)
		if (now - entry.active > flowLinger)
			this.flows.delete(key);
};

// The flows of the latest sample (by speed in one direction, if given),
// then flows that went quiet in the last few seconds, at zero speed.
History.prototype.recentFlows = function(model, direction) {
	const current = new Set(model.flows.map((flow) => flow.id || flow.destination)),
	      active = model.flows.map((flow) => flow.rx + flow.tx > 0 ? flow : Object.assign({}, flow, { idle: true })),
	      quiet = [];
	if (direction)
		active.sort((a, b) => b[direction] - a[direction]);
	for (const [ key, entry ] of this.flows)
		if (!current.has(key))
			quiet.push(Object.assign({}, entry.flow, { rx: 0, tx: 0, idle: true, active: entry.active,
				legs: entry.flow.legs.map((rate) => ({ rx: 0, tx: 0, present: rate.present })) }));
	quiet.sort((a, b) => b.active - a.active);
	return active.concat(quiet);
};

// Health changes seen between two samples, plus what the status already
// remembers (the latest outage, the latest leg error) on the first one.
History.prototype.detect = function(model) {
	const now = model.generatedAt, previous = this.previous, next = {};
	for (const leg of model.legs) {
		if (!leg.present || !leg.hasPath)
			continue;
		const p = leg.path, before = previous?.[leg.id], outages = number(p.unavailable_count) > 0,
		      state = { healthy: p.healthy !== false, udp: p.udp_capable === false ? null : !!p.udp_healthy, inMask: leg.inMask };
		next[leg.id] = state;
		if (!before) {
			if (outages && number(p.last_unavailable_age_ms) >= 0)
				this.add(now - number(p.last_unavailable_age_ms), state.healthy ? 'warn' : 'bad', leg.id,
					state.healthy ? _('Was unavailable for %s (%s)').format(formatSeconds(p.last_outage_ms), recoveryOutageCause()) :
						_('Unavailable: %s').format(recoveryOutageCause()));
		} else {
			if (before.healthy && !state.healthy)
				this.add(now, 'bad', leg.id, _('No reply for %s, taken out of use (%s)').format(formatSeconds(model.timeout), recoveryOutageCause()));
			else if (!before.healthy && state.healthy && outages)
				this.add(now, 'warn', leg.id, _('Replies again after %s, observing').format(formatSeconds(p.last_outage_ms)));
			if (!before.inMask && state.inMask && state.healthy && outages)
				this.add(now, 'good', leg.id, _('In use again'));
			if (before.udp === true && state.udp === false)
				this.add(now, 'warn', leg.id, _('UDP replies missing'));
			else if (before.udp === false && state.udp === true && number(p.udp_unavailable_count) > 0)
				this.add(now, 'good', leg.id, _('UDP replies again'));
		}
		const raw = leg.raw;
		if (raw.last_error) {
			const category = legEventCategory(raw.last_error_category, raw.last_error), signature = legEventSignature(raw);
			if (!legEventIsHarmless(raw, category) && this.errors[leg.id] !== signature)
				this.add(Date.parse(raw.last_error_at) || now, 'warn', leg.id, legEventCategoryLabel(category) + ': ' + raw.last_error);
			this.errors[leg.id] = signature;
		}
	}
	this.previous = next;
};

function setPill(rect, text, leg, prefix) {
	const look = legLook(leg);
	setAttr(rect, 'class', prefix + 'pill-' + look[1]);
	setAttr(text, 'class', prefix + 'pill-t ' + prefix + 'pt-' + look[1]);
	setText(text, look[0]);
}

function formatAgo(milliseconds) {
	return milliseconds < 1000 ? formatLatency(Math.max(milliseconds, 0.1)) : formatSeconds(milliseconds);
}

/* ========== schematic ========== */

// One connection's bytes on their way, in both directions: the send buffer
// on a sequence tape (acknowledged edge at the left), where each leg's
// send pointer is and what it still holds; on the way back, what arrived on
// each leg and what waits in the receive buffer. A tape is drawn to its
// buffer's capacity, so that it shows how full the buffer is: up, the peer's
// window and the unsent limit; down, the receive window; a typical size
// where the sing-box does not report them. Every leg's lane uses its tape's
// scale, so a byte has the same place on all of them; up, a leg also shows
// what it holds against its own limit. The busiest connection is shown
// unless one is chosen. Drawn at the width of its card, at least 1000
// units, so its text keeps its size on wide screens.

const tapeTypical = 1 << 20;

// The bytes a send buffer can hold: what the peer's window lets fly and
// what may wait unsent behind it.
function sendCapacity(send) {
	return Math.max((send.window > 0 ? send.window : tapeTypical) + send.unsentLimit, send.buffered, 1);
}

// The bytes a receive buffer can hold: the window above what was read.
function receiveCapacity(receive) {
	return Math.max(receive.window > 0 ? receive.window : tapeTypical, receive.readable + receive.gap, 1);
}

// The connection the schematic shows: the chosen one while it is listed or
// lingers, else the busiest one that reports its buffers.
function schematicFlow(ctx) {
	const wanted = ctx.page.selectedFlow, flows = ctx.model.flows.filter((flow) => flow.send || flow.receive);
	if (wanted) {
		const live = flows.find((flow) => flow.id === wanted);
		if (live)
			return { flow: live, quiet: false };
		const kept = ctx.history.flows.get(wanted);
		if (kept && (kept.flow.send || kept.flow.receive))
			return { flow: kept.flow, quiet: true };
	}
	const busiest = flows.slice().sort((a, b) => (b.rx + b.tx) - (a.rx + a.tx))[0];
	return busiest ? { flow: busiest, quiet: false } : null;
}

function flowOptionLabel(flow) {
	return '%s · ↑%s ↓%s · %s'.format(clip(flow.destination, 34), flowStateLetter(flow.up), flowStateLetter(flow.down), formatRate(flow.rx + flow.tx));
}

function buildSchematic(host, ctx, width) {
	const model = ctx.model, legs = model.legs, n = legs.length, W = width, laneH = 60,
	      secH = Math.max(178, 76 + n * laneH), x0 = 248, x1 = W - 256, rightX = W - 236,
	      st = { sections: {}, x0: x0, x1: x1, flowKey: null },
	      height = 2 * secH + 22,
	      root = svg('svg', { viewBox: '0 0 %d %d'.format(W, height), 'class': 'mp-diagram mp-pipe', role: 'img', 'aria-label': _('Schematic') });
	svg('title', { text: _('Where one connection\'s bytes are: send buffer, legs, receive buffer.') }, root);
	const defs = svg('defs', {}, root),
	      pattern = svg('pattern', { id: 'mp-gap-hatch', width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
	svg('rect', { width: 5, height: 5, 'class': 'mp-gap-bg' }, pattern);
	svg('line', { x1: 0, y1: 0, x2: 0, y2: 5, 'class': 'mp-gap-ln' }, pattern);
	const boxes = svg('g', {}, root);

	const panelRows = (parent, x, y, w, rows) => {
		const out = {};
		rows.forEach((row, index) => {
			const label = svg('text', { x: x + 14, y: y + index * 20, 'class': 'mp-lbl', text: row[0] }, parent);
			if (row[2])
				svg('title', { text: row[2] }, label);
			out[row[1]] = svg('text', { x: x + w - 14, y: y + index * 20, 'text-anchor': 'end', 'class': 'mp-num mp-live' }, parent);
		});
		return out;
	};
	const gauge = (parent, x, y, w, classes) => {
		svg('rect', { x: x, y: y, width: w, height: 8, rx: 3, 'class': 'mp-mix-bg' }, parent);
		return { x: x, w: w, parts: classes.map((name) => svg('rect', { x: x, y: y, width: 0, height: 8, 'class': name }, parent)) };
	};

	[ 'up', 'down' ].forEach((dir, sectionIndex) => {
		const s = 4 + sectionIndex * (secH + 18), sec = { legs: {} }, up = dir === 'up';
		st.sections[dir] = sec;
		// Header: direction, and the connection's state in it.
		svg('text', { x: 16, y: s + 15, 'class': 'mp-blk-title', text: up ? _('↑ Upload: this router sends') : _('↓ Download: this router receives') }, root);
		sec.state = svg('text', { x: x1, y: s + 15, 'text-anchor': 'end', 'class': 'mp-lbl mp-live' }, root);
		svg('text', { x: x0, y: s + 15, 'class': 'mp-lbl', text: _('All connections') }, root);
		sec.total = rateText(root, x0 + 150, s + 15, 'mp-sm');

		// Left and right panels.
		svg('rect', { x: 16, y: s + 24, width: 214, height: secH - 30, rx: 9, 'class': 'mp-blk' }, root);
		svg('rect', { x: rightX, y: s + 24, width: 220, height: secH - 30, rx: 9, 'class': 'mp-blk' }, root);
		if (up) {
			svg('text', { x: 30, y: s + 44, 'class': 'mp-blk-title', text: _('This router') }, root);
			svg('text', { x: 216, y: s + 44, 'text-anchor': 'end', 'class': 'mp-lbl', text: _('send buffer') }, root);
			sec.gauge = gauge(root, 30, s + 54, 186, [ 'mp-tape-fly', 'mp-tape-wait' ]);
			sec.left = panelRows(root, 16, s + 82, 214, [
				[ _('In flight'), 'inflight', _('Sent and waiting for acknowledgement.') ],
				[ _('Unsent'), 'unsent', _('Written by the application, waiting to be sent.') ],
				[ _('Peer window'), 'window', _('How much more the server accepts beyond the acknowledged data.') ],
				[ _('Oldest in flight'), 'wait', _('Time since the oldest byte in flight was sent.') ]
			]);
			svg('text', { x: rightX + 14, y: s + 44, 'class': 'mp-blk-title', text: _('Server') }, root);
			svg('text', { x: rightX + 206, y: s + 44, 'text-anchor': 'end', 'class': 'mp-lbl', text: _('resends') }, root);
			sec.right = panelRows(root, rightX, s + 70, 220, [
				[ _('Datagram RTT / RTO'), 'rtt', _('Round trip of this connection\'s datagrams, and how long a datagram waits for its acknowledgement before it is resent.') ],
				[ _('Datagrams in flight'), 'pieces', _('Pieces sent only as datagrams and waiting for acknowledgement.') ],
				[ _('Resent as datagrams'), 'dgram', _('Pieces lost on every leg and sent again as datagrams.') ],
				[ _('Resent on streams'), 'stream', _('Bytes resent on a leg\'s stream: after datagrams failed, or a leg was lost or stalled.') ],
				[ _('Copies on other legs'), 'copies', _('Copies of this small flow\'s data on the other legs\' streams.') ]
			]);
		} else {
			svg('text', { x: 30, y: s + 44, 'class': 'mp-blk-title', text: _('Server') }, root);
			svg('text', { x: 216, y: s + 44, 'text-anchor': 'end', 'class': 'mp-lbl mp-num', text: clip(model.server, 18) }, root);
			sec.left = panelRows(root, 16, s + 70, 214, [
				[ _('Send buffer'), 'buffer', _('Data the server keeps until it is acknowledged, all connections together.') ],
				[ _('Unsent limit'), 'limit', _('The most a connection may queue on the server for sending.') ],
				[ _('Resends'), 'repairs', _('Bytes the server resent, all connections together.') ],
				[ _('Last report'), 'report', _('When the server last reported its state.') ]
			]);
			svg('text', { x: rightX + 14, y: s + 44, 'class': 'mp-blk-title', text: _('This router') }, root);
			svg('text', { x: rightX + 206, y: s + 44, 'text-anchor': 'end', 'class': 'mp-lbl', text: _('receive buffer') }, root);
			sec.gauge = gauge(root, rightX + 14, s + 54, 192, [ 'mp-tape-read', 'mp-tape-miss', 'mp-tape-ooo' ]);
			sec.right = panelRows(root, rightX, s + 82, 220, [
				[ _('Waiting to be read'), 'readable', _('Arrived in order, waiting for the application to read it.') ],
				[ _('Missing at the head'), 'missing', _('Bytes still on their way while later bytes have arrived and wait for them.') ],
				[ _('Stored out of order'), 'ooo', _('Later bytes that arrived early and wait for the missing ones.') ],
				[ _('Head waiting'), 'hole', _('How long the later bytes have waited for the first missing one.') ],
				[ _('Window'), 'window', _('How much more the server may send beyond what the application has read.') ]
			]);
		}

		// The sequence tape: acknowledged (or read) edge at the left.
		const tapeY = s + 36;
		svg('rect', { x: x0, y: tapeY, width: x1 - x0, height: 14, rx: 3, 'class': 'mp-tape-bg' }, root);
		sec.segments = (up ? [ 'mp-tape-fly', 'mp-tape-wait' ] : [ 'mp-tape-read', 'mp-tape-miss', 'mp-tape-ooo' ])
			.map((name) => svg('rect', { x: x0, y: tapeY, width: 0, height: 14, 'class': name }, root));
		sec.edge = svg('line', { x1: x0, x2: x0, y1: tapeY - 4, y2: tapeY + 18, 'class': 'mp-tape-edge' }, root);
		sec.edgeText = svg('text', { x: x0, y: tapeY - 5, 'text-anchor': 'middle', 'class': 'mp-lbl', text: up ? _('sent') : _('next expected') }, root);
		if (up) {
			// How far the peer's window lets the sent edge go.
			sec.limit = svg('line', { x1: x0, x2: x0, y1: tapeY - 2, y2: tapeY + 16, 'class': 'mp-tape-limit' }, root);
			sec.limitText = svg('text', { x: x0, y: tapeY - 5, 'text-anchor': 'middle', 'class': 'mp-lbl', text: _('window') }, root);
		}
		svg('text', { x: x0, y: tapeY + 28, 'class': 'mp-lbl', text: up ? _('acknowledged') : _('read by the application') }, root);
		sec.scale = svg('text', { x: x1, y: tapeY + 28, 'text-anchor': 'end', 'class': 'mp-lbl mp-num' }, root);
		sec.empty = svg('text', { x: (x0 + x1) / 2, y: tapeY + 28, 'text-anchor': 'middle', 'class': 'mp-lbl mp-num' }, root);

		// One lane per leg: its pointer on the tape's scale and what it holds.
		legs.forEach((leg, index) => {
			const ly = s + 78 + index * laneH, area = { x: x0 - 10, y: ly - 4, width: x1 - x0 + 20, height: laneH - 4, rx: 7 },
			      box = svg('rect', Object.assign({ 'class': 'mp-legbox' }, area), boxes),
			      g = svg('g', { 'class': 'mp-leg-g', tabindex: 0, role: 'button', 'aria-label': _('Details of leg%d').format(leg.id) }, root);
			svg('rect', Object.assign({ 'class': 'mp-hit' }, area), g);
			svg('rect', { x: x0, y: ly + 2, width: 4, height: 12, rx: 2, 'class': 'mp-f-' + legColor(leg.id) }, g);
			svg('text', { x: x0 + 10, y: ly + 12, 'class': 'mp-lname', text: 'leg%d'.format(leg.id) }, g);
			svg('title', { text: displayTag(leg.tag) }, svg('text', { x: x0 + 50, y: ly + 12, 'class': 'mp-mut', text: clip(displayTag(leg.tag), 20) }, g));
			const pill = svg('rect', { x: x0 + 190, y: ly, width: 136, height: 16, rx: 8 }, g),
			      pillText = svg('text', { x: x0 + 258, y: ly + 12, 'text-anchor': 'middle' }, g);
			const badge = svg('text', { x: x0 + 336, y: ly + 12, 'class': 'mp-badge' }, g);
			const rate = rateText(g, x1 - 50, ly + 12, 'mp-sm');
			svg('title', { text: _('This leg\'s speed in this direction, all connections.') }, rate.n);
			const lineY = ly + 25;
			// Up, what the leg holds against its own limit: empty or full.
			const own = up ? gauge(g, x0, ly + 36, 90, [ 'mp-f-' + legColor(leg.id), 'mp-ptr-queue' ]) : null;
			const values = svg('text', { x: up ? x0 + 100 : x0, y: ly + 43, 'class': 'mp-lbl mp-num mp-live' }, g);
			const delivery = up ? svg('text', { x: x1, y: ly + 43, 'text-anchor': 'end', 'class': 'mp-lbl mp-num mp-live' }, g) : null;
			if (own)
				svg('title', { text: _('This connection\'s bytes held by this leg, against the leg\'s own limit; the end part still waits for the leg\'s writer.') }, values);
			svg('line', { x1: x0, x2: x1, y1: lineY, y2: lineY, 'class': 'mp-ptr-ln' }, g);
			const hold = svg('rect', { x: x0, y: lineY - 3, width: 0, height: 6, rx: 2, 'class': 'mp-ptr-hold mp-f-' + legColor(leg.id) }, g),
			      queue = svg('rect', { x: x0, y: lineY - 3, width: 0, height: 6, 'class': 'mp-ptr-queue' }, g),
			      pointer = svg('path', { d: 'M0 0', 'class': 'mp-ptr mp-f-' + legColor(leg.id) }, g),
			      far = svg('text', { x: x0 - 4, y: lineY + 4, 'text-anchor': 'end', 'class': 'mp-lbl', text: '«' }, g);
			pressable(g, () => ctx.page.selectLeg(leg.id));
			sec.legs[leg.id] = { g: g, box: box, pill: pill, pillText: pillText, badge: badge, rate: rate, values: values, hold: hold, queue: queue, pointer: pointer, far: far, lineY: lineY, own: own, delivery: delivery };
		});
	});

	st.select = h('select', { 'class': 'mp-flow-select', 'aria-label': _('Connection'), change: (event) => ctx.page.selectFlow(event.target.value) });
	st.note = h('small', {});
	host.appendChild(h('div', { 'class': 'mp-card mp-card-flush' }, [
		h('div', { 'class': 'mp-card-head' }, [ h('h3', {}, [ _('Connection pipeline'), st.note ]), st.select ]),
		h('div', { 'class': 'mp-scroll' }, root),
		h('div', { 'class': 'mp-legend' }, [
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-fly' }), _('In flight') ]),
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-wait' }), _('Unsent') ]),
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-read' }), _('Waiting to be read') ]),
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-gap' }), _('Missing') ]),
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-ooo' }), _('Stored out of order (drawn at the end)') ]),
			h('span', {}, _('A tape is as long as its buffer can hold: up, the peer\'s window and the unsent limit; down, the receive window. The legs use the same scale.')),
			h('span', {}, _('▼ marks a leg: up, the newest byte handed to it, with the bytes it still holds behind and, below, its holding against its own limit; down, the newest byte that arrived on it. Select a leg for its details.'))
		])
	]));
	return st;
}

// x of a tape position, clamped to the tape; the second value tells whether
// it was clamped at the left.
function tapeX(st, position, span) {
	const x = st.x0 + (st.x1 - st.x0) * position / span;
	return [ clamp(x, st.x0, st.x1), x < st.x0 - 0.5 ];
}

// A part of a tape; one that holds any bytes is at least 2 units wide, so
// that a nearly empty buffer still shows it is not empty.
function setSpan(rect, st, from, to, span) {
	const a = tapeX(st, Math.max(0, from), span)[0], b = tapeX(st, Math.max(0, to), span)[0];
	const width = to > from ? Math.min(Math.max(b - a, 2), st.x1 - a) : 0;
	setAttr(rect, 'x', a.toFixed(1));
	setAttr(rect, 'width', Math.max(0, width).toFixed(1));
}

function setGauge(gauge, values, total) {
	let x = gauge.x;
	values.forEach((value, index) => {
		const width = total > 0 && number(value) > 0 ? Math.max(1.5, gauge.w * Math.min(1, number(value) / total)) : 0, part = gauge.parts[index];
		setAttr(part, 'x', x.toFixed(1));
		setAttr(part, 'width', Math.max(0, Math.min(width, gauge.x + gauge.w - x)).toFixed(1));
		x += width;
	});
}

function setPointer(target, st, position, span, lane) {
	const [ x, far ] = tapeX(st, position, span), y = lane.lineY;
	setAttr(target.pointer, 'd', 'M%s %sl-5 -8h10z'.format(x.toFixed(1), (y - 3).toFixed(1)));
	target.far.style.display = far ? '' : 'none';
	return x;
}

function updateSchematic(st, ctx) {
	const model = ctx.model, remote = model.logical.remote_sender || {}, shown = schematicFlow(ctx),
	      flow = shown?.flow, flows = model.flows.filter((item) => item.send || item.receive);

	// The connection list: the busiest first; options change only when the
	// set of connections does.
	const choices = flows.slice().sort((a, b) => (b.rx + b.tx) - (a.rx + a.tx));
	if (flow && shown.quiet && !choices.some((item) => item.id === flow.id))
		choices.push(flow);
	const key = choices.map((item) => item.id).join(',');
	if (st.flowKey !== key) {
		st.flowKey = key;
		st.options = {};
		st.select.replaceChildren(h('option', { value: '' }, _('Busiest now')), ...choices.map((item) => {
			const option = h('option', { value: item.id });
			st.options[item.id] = option;
			return option;
		}));
	}
	for (const item of choices)
		if (st.options[item.id])
			setText(st.options[item.id], flowOptionLabel(item));
	st.select.value = ctx.page.selectedFlow && st.options[ctx.page.selectedFlow] ? ctx.page.selectedFlow : '';
	setText(st.note, flow ? '%s%s'.format(flow.destination, shown.quiet ? ' · ' + _('idle, last state') : '') :
		(model.flows.length ? _('this sing-box does not report connection buffers') : _('all connections idle')));

	const send = flow?.send, receive = flow?.receive, sections = st.sections;
	setRate(sections.up.total, model.agg.tx);
	setRate(sections.down.total, model.agg.rx);
	// Upload.
	const up = sections.up;
	setText(up.state, flow ? '%s · %s'.format(flowStateLabel(flow.up), formatRate(flow.tx)) : '');
	const span = send ? sendCapacity(send) : tapeTypical;
	if (send) {
		setSpan(up.segments[0], st, 0, send.inflight, span);
		setSpan(up.segments[1], st, send.inflight, send.inflight + send.unsent, span);
		const edge = tapeX(st, send.inflight, span)[0], limit = tapeX(st, send.window > 0 ? send.window : tapeTypical, span)[0];
		[ 'x1', 'x2' ].forEach((name) => setAttr(up.edge, name, edge.toFixed(1)));
		setAttr(up.edgeText, 'x', clamp(edge, st.x0 + 14, st.x1 - 14).toFixed(1));
		[ 'x1', 'x2' ].forEach((name) => setAttr(up.limit, name, limit.toFixed(1)));
		setAttr(up.limitText, 'x', clamp(limit, st.x0 + 60, st.x1 - 24).toFixed(1));
		setGauge(up.gauge, [ send.inflight, send.unsent ], span);
		setText(up.left.inflight, formatBytes(send.inflight));
		setText(up.left.unsent, formatBytes(send.unsent));
		setText(up.left.window, formatBytes(send.window));
		setText(up.left.wait, send.inflight > 0 ? formatLatency(send.headWait) : '-');
		const dg = send.datagram;
		setText(up.right.rtt, dg && dg.srtt > 0 ? '%s / %s'.format(dg.srtt < 10 ? dg.srtt.toFixed(1) : dg.srtt.toFixed(0), formatLatency(dg.rto)) : '-');
		setText(up.right.pieces, dg ? (dg.pieces ? '%d · %s'.format(dg.pieces, formatBytes(dg.bytes)) : '0') : '-');
		setText(up.right.dgram, String(send.repairs.datagram));
		setText(up.right.stream, formatBytes(send.repairs.stream + send.repairs.fallback));
		setText(up.right.copies, formatBytes(send.repairs.copies));
	} else {
		up.segments.forEach((rect) => setAttr(rect, 'width', 0));
		setGauge(up.gauge, [ 0, 0 ], 1);
		for (const name in up.left)
			setText(up.left[name], '-');
		for (const name in up.right)
			setText(up.right[name], '-');
	}
	up.edge.style.display = up.edgeText.style.display = up.limit.style.display = up.limitText.style.display = send ? '' : 'none';
	setText(up.scale, send ? formatBytes(span) : '');
	setText(up.empty, send ? _('%s of %s held (%s)').format(formatBytes(send.buffered), formatBytes(span), formatPercent(send.buffered, span)) : _('No connection to show'));

	// Download.
	const down = sections.down;
	setText(down.state, flow ? '%s · %s'.format(flowStateLabel(flow.down), formatRate(flow.rx)) : '');
	const arrived = receive ? receive.readable + receive.gap : 0;
	const rspan = receive ? receiveCapacity(receive) : tapeTypical;
	if (receive) {
		const missing = Math.max(0, receive.gap - receive.ooo);
		setSpan(down.segments[0], st, 0, receive.readable, rspan);
		setSpan(down.segments[1], st, receive.readable, receive.readable + missing, rspan);
		setSpan(down.segments[2], st, receive.readable + missing, arrived, rspan);
		const edge = tapeX(st, receive.readable, rspan)[0];
		[ 'x1', 'x2' ].forEach((name) => setAttr(down.edge, name, edge.toFixed(1)));
		setAttr(down.edgeText, 'x', clamp(edge, st.x0 + 30, st.x1 - 30).toFixed(1));
		setGauge(down.gauge, [ receive.readable, missing, receive.ooo ], rspan);
		setText(down.right.readable, formatBytes(receive.readable));
		setText(down.right.missing, formatBytes(missing));
		setText(down.right.ooo, formatBytes(receive.ooo));
		setText(down.right.hole, receive.gap > 0 ? formatLatency(receive.hole) : '-');
		setText(down.right.window, formatBytes(receive.window));
	} else {
		down.segments.forEach((rect) => setAttr(rect, 'width', 0));
		setGauge(down.gauge, [ 0, 0, 0 ], 1);
		for (const name in down.right)
			setText(down.right[name], '-');
	}
	down.edge.style.display = down.edgeText.style.display = receive && receive.gap > 0 ? '' : 'none';
	setText(down.scale, receive ? formatBytes(rspan) : '');
	setText(down.empty, receive ? _('%s of %s held (%s)').format(formatBytes(arrived), formatBytes(rspan), formatPercent(arrived, rspan)) : _('No connection to show'));
	setText(down.left.buffer, remote.available ? formatBytes(remote.replay_bytes) : '-');
	setText(down.left.limit, remote.available ? formatBytes(remote.unsent_limit_bytes) : '-');
	setText(down.left.repairs, remote.available ? formatBytes(remote.fallback_bytes) : '-');
	setText(down.left.report, remote.updated_at ? _('%s ago').format(formatSeconds(model.generatedAt - Date.parse(remote.updated_at))) : '-');

	for (const leg of model.legs) {
		const look = legLook(leg);
		for (const dir of [ 'up', 'down' ]) {
			const target = sections[dir].legs[leg.id];
			if (!target)
				continue;
			toggleClass(target.box, 'mp-sel', leg.id === ctx.page.selectedLeg);
			setAttr(target.g, 'aria-pressed', String(leg.id === ctx.page.selectedLeg));
			setPill(target.pill, target.pillText, leg, 'mp-');
			setText(target.pillText, clip(look[0], 22));
			setRate(target.rate, dir === 'up' ? leg.tx : leg.rx);
			const lane = dir === 'up' ? send?.legs[leg.id] : receive?.legs[leg.id];
			if (target.own)
				setGauge(target.own, lane && lane.present ? [ lane.inflight - Math.min(lane.queued, lane.inflight), Math.min(lane.queued, lane.inflight) ] : [ 0, 0 ], lane?.pipeline || 1);
			if (target.delivery)
				setText(target.delivery, lane && lane.present && lane.inflight > 0 ? _('delivery %s').format(formatLatency(lane.delivery)) : '');
			if (!lane || !lane.present) {
				setText(target.badge, '');
				setText(target.values, flow ? _('not attached') : '');
				setAttr(target.pointer, 'd', 'M0 0');
				setAttr(target.hold, 'width', 0);
				setAttr(target.queue, 'width', 0);
				target.far.style.display = 'none';
				continue;
			}
			if (dir === 'up') {
				const position = send.inflight - lane.lag;
				setPointer(target, st, position, span, target);
				// What the leg still holds lies behind its pointer; the
				// part still waiting for its writer is nearest to it.
				setSpan(target.hold, st, position - lane.inflight, position, span);
				setSpan(target.queue, st, position - Math.min(lane.queued, lane.inflight), position, span);
				setText(target.badge, lane.datagram ? 'UDP' : (lane.backup ? _('backup') : ''));
				setText(target.values, _('%s / %s · lag %s · queued %s').format(formatBytes(lane.inflight), formatBytes(lane.pipeline),
					formatBytes(lane.lag), formatBytes(lane.queued)));
			} else {
				setAttr(target.hold, 'width', 0);
				setAttr(target.queue, 'width', 0);
				setText(target.badge, '');
				if (lane.idle < 0) {
					setAttr(target.pointer, 'd', 'M0 0');
					target.far.style.display = 'none';
					setText(target.values, _('waiting for data'));
					continue;
				}
				setPointer(target, st, arrived - lane.lag, rspan, target);
				setText(target.values, _('lag %s · last data %s ago').format(formatBytes(lane.lag), formatAgo(lane.idle)));
			}
		}
	}
}

/* ========== control screen ========== */

function buildScreen(host, ctx, width) {
	const model = ctx.model, legs = model.legs, n = legs.length, W = width, p0 = 124, gap = 96,
	      pipeY = (index) => p0 + index * gap, last = pipeY(n - 1), mid = (p0 + last) / 2,
	      pipeEnd = W - 200, serverX = W - 174, bottom = last + 70, height = bottom + 176,
	      st = { legs: {}, load: {}, offsets: {}, tanks: [], log: [], still: reducedMotion(), clipUnits: Math.floor((W - 24 - 724 - 12) / 6.6) },
	      root = svg('svg', { viewBox: '0 0 %d %d'.format(W, height), 'class': 'mp-hmi', role: 'img', 'aria-label': _('Control screen') });
	const defs = svg('defs', {}, root),
	      pattern = svg('pattern', { id: 'mp-hmi-grid', width: 24, height: 24, patternUnits: 'userSpaceOnUse' }, defs);
	svg('path', { d: 'M24 0H0V24', 'class': 'h-gridline' }, pattern);
	svg('rect', { x: 0, y: 0, width: W, height: height, 'class': 'h-bg' }, root);
	svg('rect', { x: 0, y: 0, width: W, height: height, fill: 'url(#mp-hmi-grid)' }, root);
	svg('text', { x: 24, y: 30, 'class': 'h-hd', text: 'MULTIPATH' }, root);
	svg('text', { x: 140, y: 30, 'class': 'h-dim', text: '%s → %s'.format(clip(displayTag(model.tag), 28), clip(model.server, 30)) }, root);
	st.fresh = svg('circle', { cx: W - 158, cy: 26, r: 5 }, root);
	st.freshText = svg('text', { x: W - 148, y: 30, 'class': 'h-dim' }, root);
	st.clock = svg('text', { x: W - 24, y: 31, 'text-anchor': 'end', 'class': 'h-led h-clock' }, root);
	svg('line', { x1: 24, x2: W - 24, y1: 44, y2: 44, 'class': 'h-rule' }, root);

	const panelH = last + 44 - 64;
	svg('rect', { x: 24, y: 64, width: 150, height: panelH, rx: 6, 'class': 'h-panel' }, root);
	svg('text', { x: 36, y: 84, 'class': 'h-dim', text: _('This router') }, root);
	svg('text', { x: 36, y: 114, 'class': 'h-dim h-mid', text: '↓' }, root);
	st.rx = svg('text', { x: 162, y: 114, 'text-anchor': 'end', 'class': 'h-led h-big' }, root);
	st.rxUnit = svg('text', { x: 162, y: 128, 'text-anchor': 'end', 'class': 'h-dim h-sm' }, root);
	svg('text', { x: 36, y: 152, 'class': 'h-dim', text: '↑' }, root);
	st.tx = svg('text', { x: 162, y: 152, 'text-anchor': 'end', 'class': 'h-led h-mid' }, root);
	st.txUnit = svg('text', { x: 162, y: 165, 'text-anchor': 'end', 'class': 'h-dim h-sm' }, root);
	svg('text', { x: 36, y: 190, 'class': 'h-dim', text: 'TCP' }, root);
	st.conns = svg('text', { x: 162, y: 190, 'text-anchor': 'end', 'class': 'h-led' }, root);
	svg('text', { x: 36, y: 210, 'class': 'h-dim', text: 'UDP' }, root);
	st.udp = svg('text', { x: 162, y: 210, 'text-anchor': 'end', 'class': 'h-led' }, root);

	svg('rect', { x: serverX, y: 64, width: 150, height: panelH, rx: 6, 'class': 'h-panel' }, root);
	svg('text', { x: serverX + 12, y: 84, 'class': 'h-dim', text: _('Server') }, root);
	svg('text', { x: serverX + 12, y: 102, 'class': 'h-dim h-sm', text: clip(model.server, 22) }, root);
	st.server = {};
	[ [ _('Protocol'), 'protocol' ], [ _('Memory'), 'memory' ], [ _('Last report'), 'report' ], [ _('Resends'), 'repairs' ] ].forEach((row, index) => {
		svg('text', { x: serverX + 12, y: 132 + index * 24, 'class': 'h-dim', text: row[0] }, root);
		st.server[row[1]] = svg('text', { x: serverX + 138, y: 132 + index * 24, 'text-anchor': 'end', 'class': 'h-led' }, root);
	});

	const casings = svg('g', {}, root), fluids = svg('g', {}, root), gauges = svg('g', {}, root), hits = svg('g', {}, root),
	      top0 = pipeY(0) - 19;
	for (const [ x, from, to ] of [ [ 200, 174, 200 ], [ pipeEnd, pipeEnd, serverX ] ]) {
		const d = 'M%d %sH%dM%d %dV%d'.format(from, mid, to, x, top0, last);
		svg('path', { d: d, 'class': 'h-co' }, casings);
		svg('path', { d: d, 'class': 'h-ci' }, casings);
	}
	legs.forEach((leg, index) => {
		const y = pipeY(index), uy = y - 19, cx = pipeEnd - 196, lossX = pipeEnd - 148;
		svg('path', { d: 'M200 %dH%d'.format(uy, pipeEnd), 'class': 'h-uco' }, casings);
		svg('path', { d: 'M200 %dH%d'.format(uy, pipeEnd), 'class': 'h-uci' }, casings);
		const casing = svg('path', { d: 'M200 %dH%d'.format(y, pipeEnd), 'class': 'h-co' }, casings);
		svg('path', { d: 'M200 %dH%d'.format(y, pipeEnd), 'class': 'h-ci' }, casings);
		const fluid = svg('path', { d: 'M%d %dH200'.format(pipeEnd, y), 'class': 'h-fluid' }, fluids);
		const upFluid = svg('path', { d: 'M200 %dH%d'.format(uy, pipeEnd), 'class': 'h-ufluid' }, fluids);
		const valve = (x) => {
			const g = svg('g', {}, gauges);
			return {
				a: svg('polygon', { points: '%d,%d %d,%d %d,%d'.format(x - 11, y - 11, x - 11, y + 11, x, y) }, g),
				b: svg('polygon', { points: '%d,%d %d,%d %d,%d'.format(x + 11, y - 11, x + 11, y + 11, x, y) }, g),
				bar: svg('line', { x1: x, x2: x, y1: y - 14, y2: y + 14, 'class': 'h-vbar' }, g),
				lamp: svg('circle', { cx: x, cy: y + 21, r: 4.5 }, g)
			};
		};
		const left = valve(248), right = valve(pipeEnd - 44);
		// The name gets what the line leaves before the RTT gauge.
		const mode = clip(modeSummary(leg), 16), room = Math.floor((cx - 24 - 278) / 6.6) - textUnits(mode) - 10;
		svg('text', { x: 278, y: y + 40, 'class': 'h-dim', text: 'LEG%d  %s  %s'.format(leg.id, clip(displayTag(leg.tag), clamp(room, 14, 40)), mode) }, gauges);
		const state = svg('text', { x: 278, y: y + 56 }, gauges);
		const totals = svg('text', { x: pipeEnd, y: y + 56, 'text-anchor': 'end', 'class': 'h-dim' }, gauges);
		svg('rect', { x: 352, y: y - 25, width: 168, height: 50, rx: 4, 'class': 'h-meter' }, gauges);
		svg('text', { x: 362, y: y - 11, 'class': 'h-dim h-sm', text: _('Traffic') }, gauges);
		svg('text', { x: 362, y: y + 7, 'class': 'h-dim h-mid', text: '↓' }, gauges);
		svg('text', { x: 466, y: y + 7, 'text-anchor': 'end', 'class': 'h-ghost h-big', text: '8888' }, gauges);
		const rx = svg('text', { x: 466, y: y + 7, 'text-anchor': 'end', 'class': 'h-led h-big' }, gauges);
		const rxUnit = svg('text', { x: 471, y: y + 7, 'class': 'h-dim h-sm' }, gauges);
		svg('text', { x: 362, y: y + 20, 'class': 'h-dim h-sm', text: '↑' }, gauges);
		const tx = svg('text', { x: 466, y: y + 20, 'text-anchor': 'end', 'class': 'h-led' }, gauges);
		const txUnit = svg('text', { x: 471, y: y + 20, 'class': 'h-dim h-sm' }, gauges);
		svg('circle', { cx: cx, cy: y, r: 30, 'class': 'h-meter' }, gauges);
		svg('path', { d: 'M%d %dA21 21 0 0 1 %d %d'.format(cx - 21, y, cx + 21, y), 'class': 'h-arc-t' }, gauges);
		const arc = svg('path', { 'class': 'h-arc-v' }, gauges);
		const needle = svg('line', { x1: cx, y1: y, x2: cx - 18, y2: y, 'class': 'h-needle' }, gauges);
		svg('circle', { cx: cx, cy: y, r: 2.5, 'class': 'h-idle' }, gauges);
		const rtt = svg('text', { x: cx, y: y + 17, 'text-anchor': 'middle', 'class': 'h-led' }, gauges);
		svg('text', { x: cx, y: y + 44, 'text-anchor': 'middle', 'class': 'h-dim h-sm', text: 'RTT ms' }, gauges);
		// Check loss: a bar and its reading in one box, off the pipe.
		svg('rect', { x: lossX, y: y - 25, width: 76, height: 50, rx: 4, 'class': 'h-meter' }, gauges);
		svg('rect', { x: lossX + 8, y: y - 20, width: 8, height: 40, rx: 2, 'class': 'h-seg-off' }, gauges);
		const lossBar = svg('rect', { x: lossX + 8, y: y + 20, width: 8, height: 0, rx: 2 }, gauges);
		const loss = svg('text', { x: lossX + 68, y: y + 3, 'text-anchor': 'end', 'class': 'h-led' }, gauges);
		svg('text', { x: lossX + 68, y: y + 18, 'text-anchor': 'end', 'class': 'h-dim h-sm', text: _('Loss') }, gauges);
		const hit = svg('g', { 'class': 'h-hit-g', tabindex: 0, role: 'button', 'aria-label': _('Details of leg%d').format(leg.id) }, hits);
		svg('rect', { x: 206, y: y - 36, width: pipeEnd - 212, height: 98, rx: 6, 'class': 'h-hit' }, hit);
		pressable(hit, () => ctx.page.selectLeg(leg.id));
		st.legs[leg.id] = { casing: casing, fluid: fluid, upFluid: upFluid, left: left, right: right, state: state, rx: rx, rxUnit: rxUnit, tx: tx, txUnit: txUnit,
			arc: arc, needle: needle, rtt: rtt, lossBar: lossBar, loss: loss, totals: totals, lineUnits: Math.floor((pipeEnd - 278 - 12) / 6.6), cx: cx, y: y, hit: hit };
		st.offsets[leg.id] = { down: 0, up: 0 };
	});

	svg('rect', { x: 24, y: bottom, width: 360, height: 160, rx: 6, 'class': 'h-panel' }, root);
	svg('text', { x: 36, y: bottom + 22, 'class': 'h-dim', text: _('Load: current / peak since start') }, root);
	legs.slice(0, 3).forEach((leg, index) => {
		const y = bottom + 50 + index * 32, segments = [];
		svg('text', { x: 36, y: y + 4, 'class': 'h-dim', text: 'LEG%d'.format(leg.id) }, root);
		for (let j = 0; j < 20; j++)
			segments.push(svg('rect', { x: 84 + j * 12, y: y - 7, width: 10, height: 14, rx: 1.5, 'class': 'h-seg-off' }, root));
		st.load[leg.id] = { segments: segments, value: svg('text', { x: 372, y: y + 4, 'text-anchor': 'end', 'class': 'h-led' }, root) };
	});
	svg('text', { x: 36, y: bottom + 150, 'class': 'h-dim h-sm', text: _('Orange: over 90% of the peak, the leg runs at capacity') }, root);

	svg('rect', { x: 396, y: bottom, width: 196, height: 160, rx: 6, 'class': 'h-panel' }, root);
	svg('text', { x: 408, y: bottom + 22, 'class': 'h-dim', text: _('Memory') }, root);
	[ _('This router'), _('Server') ].forEach((label, index) => {
		const x = 428 + index * 86, y = bottom + 32, tankH = 86;
		svg('rect', { x: x, y: y, width: 56, height: tankH, rx: 6, 'class': 'h-tank' }, root);
		const fill = svg('rect', { x: x + 3, y: y + tankH - 3, width: 50, height: 0, rx: 3, 'class': 'h-tank-f' }, root);
		const pressure = svg('line', { x1: x - 4, x2: x + 60, y1: y, y2: y, 'class': 'h-press' }, root);
		const value = svg('text', { x: x + 28, y: bottom + 134, 'text-anchor': 'middle', 'class': 'h-led' }, root);
		const scale = svg('text', { x: x + 28, y: bottom + 150, 'text-anchor': 'middle', 'class': 'h-dim h-sm' }, root);
		svg('title', { text: label }, value);
		st.tanks.push({ fill: fill, pressure: pressure, value: value, scale: scale, label: label, y: y, h: tankH, current: 0, target: 0 });
	});

	svg('rect', { x: 604, y: bottom, width: W - 628, height: 160, rx: 6, 'class': 'h-panel' }, root);
	svg('text', { x: 616, y: bottom + 22, 'class': 'h-dim', text: _('Events') }, root);
	for (let j = 0; j < 6; j++) {
		const y = bottom + 46 + j * 19;
		st.log.push({ time: svg('text', { x: 616, y: y, 'class': 'h-dim' }, root), leg: svg('text', { x: 682, y: y, 'class': 'h-led' }, root),
			text: svg('text', { x: 724, y: y }, root) });
	}
	host.appendChild(h('div', { 'class': 'mp-hmi-wrap' }, root));
	return st;
}

function screenClass(status) {
	return { carrying: 'good', idle: 'good', standby: 'good', on_demand: 'idle', absent: 'idle', late: 'warn', observing: 'warn', unavailable: 'bad', offline: 'bad' }[status] || 'idle';
}

function updateScreen(st, ctx) {
	const model = ctx.model, agg = model.agg, remote = model.logical.remote_sender || {}, memory = model.node.memory || {};
	setAttr(st.fresh, 'class', model.stale ? 'h-warn h-blink' : 'h-good');
	setText(st.freshText, model.stale ? _('Stale') : _('Live'));
	setText(st.clock, formatClock(model.generatedAt));
	let parts = rateParts(agg.rx);
	setText(st.rx, parts[0]);
	setText(st.rxUnit, parts[1]);
	parts = rateParts(agg.tx);
	setText(st.tx, parts[0]);
	setText(st.txUnit, parts[1]);
	setText(st.conns, agg.connections);
	setText(st.udp, agg.udp.direct ? _('%d direct').format(number(agg.udp.associations)) : String(number(agg.udp.associations)));
	setText(st.server.protocol, protocolShort(model.node.server_protocol));
	setText(st.server.memory, remote.updated_at ? formatBytes(remote.memory_used_bytes) : '-');
	setText(st.server.report, remote.updated_at ? formatSeconds(model.generatedAt - Date.parse(remote.updated_at)) : '-');
	setText(st.server.repairs, remote.available ? formatBytes(remote.fallback_bytes) : '-');
	for (const leg of model.legs) {
		const target = st.legs[leg.id];
		if (!target)
			continue;
		const tone = screenClass(leg.status), blink = leg.status === 'late' || leg.status === 'observing', look = legLook(leg);
		toggleClass(target.hit, 'mp-sel', leg.id === ctx.page.selectedLeg);
		for (const valve of [ target.left, target.right ]) {
			setAttr(valve.a, 'class', 'h-valve h-' + tone);
			setAttr(valve.b, 'class', 'h-valve h-' + tone);
			setAttr(valve.lamp, 'class', 'h-' + tone + (blink ? ' h-blink' : ''));
			valve.bar.style.display = tone === 'bad' ? '' : 'none';
		}
		setAttr(target.casing, 'class', 'h-co' + (tone === 'warn' ? ' h-co-warn' : (tone === 'bad' ? ' h-co-bad' : '')));
		target.fluid.style.display = leg.rx + leg.tx > 0 ? '' : 'none';
		target.upFluid.style.display = leg.tx > 0 ? '' : 'none';
		setAttr(target.fluid, 'class', 'h-fluid ' + (tone === 'warn' ? 'h-fl-warn' : (leg.bulkRx > leg.smallRx ? 'h-fl-bulk' : 'h-fl-small')));
		setAttr(target.upFluid, 'class', 'h-ufluid ' + (tone === 'warn' ? 'h-fl-warn' : (leg.bulkTx > leg.smallTx ? 'h-fl-bulk' : 'h-fl-small')));
		setAttr(target.state, 'class', 'h-t-' + look[1]);
		setText(target.state, look[0]);
		parts = rateParts(leg.rx);
		setText(target.rx, parts[0]);
		setText(target.rxUnit, parts[1]);
		parts = rateParts(leg.tx);
		setText(target.tx, parts[0]);
		setText(target.txUnit, parts[1]);
		const fraction = leg.rtt == null ? 0 : clamp(leg.rtt / 300, 0, 1), angle = Math.PI + fraction * Math.PI;
		setAttr(target.arc, 'd', fraction > 0 ? 'M%d %dA21 21 0 0 1 %s %s'.format(target.cx - 21, target.y,
			(target.cx + 21 * Math.cos(angle)).toFixed(1), (target.y + 21 * Math.sin(angle)).toFixed(1)) : 'M0 0');
		setAttr(target.needle, 'x2', (target.cx + 18 * Math.cos(angle)).toFixed(1));
		setAttr(target.needle, 'y2', (target.y + 18 * Math.sin(angle)).toFixed(1));
		setText(target.rtt, leg.rtt == null ? '-' : leg.rtt.toFixed(0));
		const loss = leg.loss == null ? 0 : leg.loss, lossFraction = clamp(loss / 50, 0, 1);
		setAttr(target.lossBar, 'y', (target.y + 20 - 40 * lossFraction).toFixed(1));
		setAttr(target.lossBar, 'height', (40 * lossFraction).toFixed(1));
		setAttr(target.lossBar, 'class', loss < 5 ? 'h-good' : (loss < 20 ? 'h-warn' : 'h-bad'));
		setText(target.loss, leg.loss == null ? '-' : shortPercent(leg.loss) + '%');
		// The state and the totals share a line; when it is full, the
		// connection count gives way.
		const totals = [ _('%d connections').format(leg.connections), dataTotal(leg), wireTotal(leg) ].filter(Boolean);
		if (textUnits(look[0]) + textUnits(totals.join('   ')) > target.lineUnits)
			totals.shift();
		setText(target.totals, totals.join('   '));
		const load = st.load[leg.id];
		if (load) {
			const fraction = leg.peakRx > 0 ? leg.rx / leg.peakRx : 0, lit = Math.round(clamp(fraction, 0, 1) * 20);
			load.segments.forEach((segment, j) => setAttr(segment, 'class', j < lit ? (j >= 18 ? 'h-seg-hot' : 'h-seg-on') : 'h-seg-off'));
			setText(load.value, leg.peakRx > 0 ? Math.round(Math.min(fraction, 1) * 100) + '%' : '-');
		}
	}
	const limit = number(memory.limit_bytes), threshold = number(memory.pressure_threshold_bytes),
	      remotePeak = number(remote.memory_peak_used_bytes), tanks = st.tanks;
	tanks[0].target = limit > 0 ? number(memory.used_bytes) / limit : 0;
	setText(tanks[0].value, formatBytes(memory.used_bytes));
	setText(tanks[0].scale, limit > 0 ? _('of %s').format(formatBytes(limit)) : '-');
	setAttr(tanks[0].pressure, 'y1', (tanks[0].y + tanks[0].h * (1 - (limit > 0 && threshold > 0 ? threshold / limit : 0.94))).toFixed(1));
	setAttr(tanks[0].pressure, 'y2', tanks[0].pressure.getAttribute('y1'));
	tanks[1].target = remotePeak > 0 ? number(remote.memory_used_bytes) / remotePeak : 0;
	setText(tanks[1].value, remote.updated_at ? formatBytes(remote.memory_used_bytes) : '-');
	setText(tanks[1].scale, remotePeak > 0 ? _('peak %s').format(formatBytes(remotePeak)) : '-');
	tanks[1].pressure.style.display = 'none';
	st.log.forEach((row, index) => {
		const event = ctx.history.events[index];
		setText(row.time, event ? formatClock(event.at) : '');
		setText(row.leg, event ? 'LEG%d'.format(event.leg) : '');
		setAttr(row.text, 'class', event ? 'h-t-' + (event.level === 'good' ? 'good' : event.level) : 'h-dim');
		setText(row.text, event ? clip(event.text, st.clipUnits) : (index ? '' : _('No events since this page opened')));
	});
}

function frameScreen(st, now, dt, ctx) {
	const moving = !ctx.model.stale && !st.still;
	for (const leg of ctx.model.legs) {
		const target = st.legs[leg.id], offset = st.offsets[leg.id];
		if (!target)
			continue;
		if (moving) {
			const mbitDown = leg.rx * 8 / 1e6, mbitUp = leg.tx * 8 / 1e6;
			offset.down -= (mbitDown > 0.001 ? 20 + 9 * Math.sqrt(mbitDown) : 0) * dt;
			offset.up -= (mbitUp > 0.001 ? 14 + 6 * Math.sqrt(mbitUp) : 0) * dt;
		}
		target.fluid.style.strokeDashoffset = offset.down.toFixed(1);
		target.upFluid.style.strokeDashoffset = offset.up.toFixed(1);
	}
	for (const tank of st.tanks) {
		tank.current += (tank.target - tank.current) * Math.min(1, dt * 4);
		const level = Math.max(1.5, (tank.h - 6) * clamp(tank.current, 0, 1));
		tank.fill.setAttribute('y', (tank.y + tank.h - 3 - level).toFixed(1));
		tank.fill.setAttribute('height', level.toFixed(1));
	}
}

/* ========== flow map ========== */

const flowSlots = [ 96, 60, 44, 36, 36, 36 ];

function flowValue(bytesPerSecond) {
	return Math.log2(1 + Math.max(0, number(bytesPerSecond)) * 8 / 1e6 * 4);
}

function sparkPath(values, x0, baseline, width, height, max) {
	const count = values.length;
	let line = '';
	values.forEach((value, index) => {
		const x = x0 + width * (index + historyLength - count) / (historyLength - 1),
		      y = baseline - height * Math.min(1, number(value) / max);
		line += (index ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
	});
	const start = x0 + width * (historyLength - count) / (historyLength - 1);
	return { line: line || 'M0 0', area: count ? '%sL%s %sL%s %sZ'.format(line, x0 + width, baseline, start.toFixed(1), baseline) : 'M0 0' };
}

function buildFlowMap(host, ctx, width) {
	const model = ctx.model, legs = model.legs, n = legs.length, rowH = 150, W = width,
	      legX = W - 450, px = legX + 30, pr = W - 28, midX = (238 + legX) / 2,
	      st = { kpi: {}, slots: [], legs: {}, k: 7, legX: legX, midX: midX };
	const kpi = (label, extra) => {
		const value = h('span', { 'class': 'mp-n' }), unit = h('span', { 'class': 'mp-u' });
		const node = h('div', { 'class': 'mp-card mp-kpi' }, [ h('div', { 'class': 'mp-kpi-l' }, label), h('div', { 'class': 'mp-kpi-v mp-live' }, [ value, unit ]) ].concat(extra || []));
		return { node: node, value: value, unit: unit };
	};
	const spark = () => {
		const root = svg('svg', { viewBox: '0 0 120 26', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
		return { root: root, area: svg('path', { 'class': 'mp-sa' }, root), line: svg('path', { 'class': 'mp-sl' }, root) };
	};
	const rxSpark = spark(), txSpark = spark(), mixText = h('div', { 'class': 'mp-kpi-s' }),
	      mix = [ h('i', { 'class': 'mp-ms' }), h('i', { 'class': 'mp-mb' }), h('i', { 'class': 'mp-mf' }) ],
	      dots = h('div', { 'class': 'mp-dots' }), copyText = h('div', { 'class': 'mp-kpi-s' }), udpText = h('div', { 'class': 'mp-kpi-s' });
	st.kpi = {
		rx: kpi(_('Download'), rxSpark.root), tx: kpi(_('Upload'), txSpark.root),
		conns: kpi(_('TCP connections'), [ mixText, h('div', { 'class': 'mp-mixbar' }, mix) ]),
		legs: kpi(_('Legs'), dots),
		copies: kpi(_('Copy overhead'), [ copyText, udpText ])
	};
	Object.assign(st, { rxSpark: rxSpark, txSpark: txSpark, mixText: mixText, mix: mix, dots: dots, copyText: copyText, udpText: udpText, dotItems: {} });
	legs.forEach((leg) => {
		const dot = h('i');
		dots.appendChild(h('span', {}, [ dot, 'leg%d'.format(leg.id) ]));
		st.dotItems[leg.id] = dot;
	});

	const slotsH = flowSlots.reduce((sum, slot) => sum + slot, 0) + 44, height = Math.max(slotsH + 30, n * rowH + 16);
	const root = svg('svg', { viewBox: '0 0 %d %d'.format(W, height), 'class': 'mp-diagram mp-sankey', role: 'img', 'aria-label': _('Flow map') });
	const defs = svg('defs', {}, root),
	      pattern = svg('pattern', { id: 'mp-hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
	svg('rect', { width: 6, height: 6, 'class': 'mp-hatch-bg' }, pattern);
	svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, 'class': 'mp-hatch-ln' }, pattern);
	const boxes = svg('g', {}, root), bands = svg('g', {}, root), nodes = svg('g', {}, root), legGroup = svg('g', {}, root);
	st.empty = svg('text', { x: midX, y: (14 + slotsH) / 2, 'text-anchor': 'middle', 'class': 'mp-lbl', text: _('No traffic in the latest sample.') }, root);
	st.legY = {};
	legs.forEach((leg, index) => { st.legY[leg.id] = height / 2 + (index - (n - 1) / 2) * rowH; });
	let y = 14;
	for (const slotH of flowSlots.concat([ 44 ])) {
		const cy = y + slotH / 2, slot = { y: y, h: slotH, bands: {} };
		slot.rect = svg('rect', { x: 230, width: 8, rx: 2, y: cy, height: 0 }, nodes);
		slot.name = svg('text', { x: 222, y: cy - 2, 'text-anchor': 'end', 'class': 'mp-fl-dst' }, nodes);
		slot.title = svg('title', {}, slot.name);
		slot.rate = svg('text', { x: 222, y: cy + 12, 'text-anchor': 'end', 'class': 'mp-fl-rate mp-mut mp-num' }, nodes);
		legs.forEach((leg) => { slot.bands[leg.id] = svg('path', { d: 'M0 0', 'class': 'mp-band' }, bands); });
		st.slots.push(slot);
		y += slotH;
	}
	// Each leg: name and state; what it carries; speed, round trip and
	// loss now; traffic since start; the last minute; health.
	legs.forEach((leg) => {
		const cy = st.legY[leg.id], area = { x: legX - 8, y: cy - 62, width: pr - legX + 14, height: rowH - 10, rx: 8 },
		      box = svg('rect', Object.assign({ 'class': 'mp-legbox' }, area), boxes),
		      g = svg('g', { 'class': 'mp-leg-g', tabindex: 0, role: 'button', 'aria-label': _('Details of leg%d').format(leg.id) }, legGroup);
		svg('rect', Object.assign({ 'class': 'mp-hit' }, area), g);
		const node = svg('rect', { x: legX, width: 12, rx: 2, y: cy, height: 0 }, g);
		svg('text', { x: px, y: cy - 40, 'class': 'mp-leg-name', text: 'leg%d'.format(leg.id) }, g);
		const name = svg('text', { x: px + 44, y: cy - 40, 'class': 'mp-mut', text: clip(displayTag(leg.tag), 28) }, g);
		svg('title', { text: displayTag(leg.tag) }, name);
		const pill = svg('rect', { x: pr - 136, y: cy - 54, width: 136, height: 20, rx: 10 }, g);
		const pillText = svg('text', { x: pr - 68, y: cy - 40, 'text-anchor': 'middle' }, g);
		const carries = svg('text', { x: px, y: cy - 21, 'class': 'mp-lbl' }, g);
		const udp = svg('text', { x: pr, y: cy - 21, 'text-anchor': 'end', 'class': 'mp-lbl' }, g);
		const my = cy + 2;
		svg('text', { x: px, y: my, 'class': 'mp-lbl', text: '↓' }, g);
		const rx = rateText(g, px + 68, my);
		svg('text', { x: px + 128, y: my, 'class': 'mp-lbl', text: '↑' }, g);
		const tx = rateText(g, px + 188, my);
		svg('text', { x: px + 244, y: my, 'class': 'mp-lbl', text: 'RTT' }, g);
		const rtt = svg('text', { x: px + 300, y: my, 'text-anchor': 'end', 'class': 'mp-num mp-mid mp-live' }, g);
		svg('text', { x: px + 304, y: my, 'class': 'mp-unit', text: 'ms' }, g);
		svg('text', { x: px + 322, y: my, 'class': 'mp-lbl', text: _('Loss') }, g);
		const loss = svg('text', { x: px + 374, y: my, 'text-anchor': 'end', 'class': 'mp-num mp-mid mp-live' }, g);
		svg('text', { x: px + 378, y: my, 'class': 'mp-unit', text: '%' }, g);
		const total = svg('text', { x: px, y: cy + 21, 'class': 'mp-lbl mp-num' }, g);
		svg('title', { text: dataHelp() }, total);
		const wire = svg('text', { x: pr, y: cy + 21, 'text-anchor': 'end', 'class': 'mp-lbl mp-num' }, g);
		svg('title', { text: wireHelp() }, wire);
		svg('line', { x1: px, x2: px + 190, y1: cy + 52, y2: cy + 52, 'class': 'mp-rule' }, g);
		const sparkArea = svg('path', { 'class': 'mp-sp-a mp-f-' + legColor(leg.id) }, g),
		      sparkLine = svg('path', { 'class': 'mp-sp-l mp-s-' + legColor(leg.id) }, g),
		      rttLine = svg('path', { 'class': 'mp-sp-rtt' }, g);
		const sparkLabel = svg('text', { x: px, y: cy + 66, 'class': 'mp-lbl' }, g);
		svg('text', { x: px + 210, y: cy + 66, 'class': 'mp-lbl', text: _('RTT, 60 s') }, g);
		const rttRange = svg('text', { x: pr, y: cy + 66, 'text-anchor': 'end', 'class': 'mp-lbl mp-num' }, g);
		const strip = svg('g', {}, g);
		svg('title', { text: _('Health over the last 5 minutes while this page was open: green usable, amber late or observing, red unavailable, grey on standby.') }, strip);
		pressable(g, () => ctx.page.selectLeg(leg.id));
		st.legs[leg.id] = { g: g, box: box, node: node, pill: pill, pillText: pillText, carries: carries, udp: udp, rx: rx, tx: tx, rtt: rtt, loss: loss,
			total: total, wire: wire, px: px, pr: pr, sparkArea: sparkArea, sparkLine: sparkLine, sparkLabel: sparkLabel, rttLine: rttLine, rttRange: rttRange,
			strip: strip, stripKey: '', cy: cy };
	});

	const tip = h('div', { 'class': 'mp-tip', hidden: true });
	st.direction = {};
	const directionButtons = [ [ 'rx', _('Download') ], [ 'tx', _('Upload') ] ].map(([ key, label ]) => {
		const button = h('button', { type: 'button', 'aria-pressed': String(ctx.page.flowDirection === key), click: () => ctx.page.setFlowDirection(key) }, label);
		st.direction[key] = button;
		return button;
	});
	const card = h('div', { 'class': 'mp-card mp-card-flush mp-flowmap' }, [
		h('div', { 'class': 'mp-card-head' }, [ h('h3', {}, [ _('Connections to legs'), h('small', {}, _('fastest connections now')) ]),
			h('div', { 'class': 'mp-seg', role: 'group', 'aria-label': _('Direction') }, directionButtons) ]),
		h('div', { 'class': 'mp-scroll' }, root),
		h('div', { 'class': 'mp-legend' }, [
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-wide mp-sw-bulk' }), _('Bulk flow: its share on each leg') ]),
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-hatch' }), _('Small flow: on every leg carrying small flows') ]),
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-wide mp-sw-rest' }), _('Other connections and UDP') ]),
			h('span', {}, _('Widths on a log scale; hover for numbers, select a leg for its details.'))
		]),
		tip
	]);
	card.addEventListener('pointermove', (event) => {
		const target = event.target?.closest ? event.target.closest('[data-tip]') : null;
		if (!target) {
			tip.hidden = true;
			return;
		}
		tip.textContent = target.getAttribute('data-tip');
		tip.hidden = false;
		const box = card.getBoundingClientRect();
		let x = event.clientX - box.left + 14;
		if (x + tip.offsetWidth > box.width - 8)
			x = event.clientX - box.left - tip.offsetWidth - 14;
		tip.style.left = Math.max(4, x) + 'px';
		tip.style.top = (event.clientY - box.top + 14) + 'px';
	});
	card.addEventListener('pointerleave', () => { tip.hidden = true; });
	host.appendChild(h('div', { 'class': 'mp-stack' }, [ h('div', { 'class': 'mp-kpis' }, Object.values(st.kpi).map((item) => item.node)), card ]));
	return st;
}

function updateFlowMap(st, ctx) {
	const model = ctx.model, agg = model.agg, history = ctx.history, direction = ctx.page.flowDirection, legs = model.legs,
	      legX = st.legX, bandMid = (238 + legX) / 2;
	let parts = rateParts(agg.rx);
	setText(st.kpi.rx.value, parts[0]);
	setText(st.kpi.rx.unit, parts[1]);
	parts = rateParts(agg.tx);
	setText(st.kpi.tx.value, parts[0]);
	setText(st.kpi.tx.unit, parts[1]);
	for (const [ ring, target ] of [ [ history.agg.rx, st.rxSpark ], [ history.agg.tx, st.txSpark ] ]) {
		const path = sparkPath(ring, 0, 25, 120, 22, niceCeiling(Math.max(1, ...ring) * 1.05));
		setAttr(target.area, 'd', path.area);
		setAttr(target.line, 'd', path.line);
	}
	const down = agg.down, total = number(down.small) + number(down.bulk) + number(down.failover) || 1;
	setText(st.kpi.conns.value, agg.connections);
	setText(st.mixText, _('Download: small %d · bulk %d').format(number(down.small), number(down.bulk)) +
		(number(down.failover) ? ' · ' + _('failover %d').format(number(down.failover)) : ''));
	[ down.small, down.bulk, down.failover ].forEach((count, index) => setWidth(st.mix[index], number(count) / total));
	const main = legs.filter((leg) => leg.present && leg.downloadMode !== 'backup'),
	      usable = main.filter((leg) => leg.inMask && leg.status !== 'unavailable' && leg.status !== 'offline').length,
	      backups = legs.filter((leg) => leg.present && leg.downloadMode === 'backup').length;
	setText(st.kpi.legs.value, '%d/%d'.format(usable, main.length));
	setText(st.kpi.legs.unit, backups ? _('usable · %d backup').format(backups) : _('usable'));
	for (const leg of legs)
		if (st.dotItems[leg.id])
			setAttr(st.dotItems[leg.id], 'class', 'mp-d-' + legLook(leg)[1]);
	setText(st.kpi.copies.value, shortPercent(agg.copyRx));
	setText(st.kpi.copies.unit, '%');
	setText(st.copyText, _('Share of the legs\' downloads that are copies of small flows'));
	setText(st.udpText, agg.udp.direct ? _('UDP: %d associations, direct').format(number(agg.udp.associations)) :
		_('UDP: %d associations, small %d, bulk %d').format(number(agg.udp.associations), number(agg.udp.small_up), number(agg.udp.bulk_up)));
	for (const key in st.direction)
		setAttr(st.direction[key], 'aria-pressed', String(key === direction));

	// The fastest flows in fixed slots; flows that just went quiet stay a
	// few seconds if a slot is free; then everything else.
	const flows = history.recentFlows(model, direction).slice(0, flowSlots.length),
	      items = flows.map((flow) => ({
		      name: flow.destination, rate: flow[direction], kind: (direction === 'rx' ? flow.down : flow.up), idle: flow.idle,
		      legs: legs.map((leg) => number(flow.legs[leg.id]?.[direction]))
	      }));
	st.empty.style.display = items.length ? 'none' : '';
	while (items.length < flowSlots.length)
		items.push(null);
	const legRates = legs.map((leg) => leg[direction]),
	      listed = legs.map((leg, index) => items.reduce((sum, item) => sum + (item ? item.legs[index] : 0), 0));
	items.push({ name: _('Other connections and UDP'), rest: true, kind: 'rest',
		rate: Math.max(0, agg[direction] - items.reduce((sum, item) => sum + (item ? item.rate : 0), 0)),
		legs: legRates.map((rate, index) => Math.max(0, rate - listed[index])) });
	const widths = items.map((item, index) => {
		const slot = st.slots[index];
		if (!item) {
			setAttr(slot.rect, 'height', 0);
			setText(slot.name, '');
			setText(slot.title, '');
			setText(slot.rate, '');
			slot.rect.removeAttribute('data-tip');
			return null;
		}
		const nodeH = clamp(flowValue(item.rate) * st.k, item.rate > 0 ? 3 : 0, slot.h - 8), top = slot.y + (slot.h - nodeH) / 2,
		      sum = item.legs.reduce((a, b) => a + b, 0), kind = item.rest ? 'rest' : ({ small: 'small', bulk: 'bulk', failover: 'failover' }[item.kind] || 'rest');
		setAttr(slot.rect, 'y', top.toFixed(1));
		setAttr(slot.rect, 'height', nodeH.toFixed(1));
		setAttr(slot.rect, 'class', 'mp-fn-' + kind);
		setAttr(slot.name, 'class', 'mp-fl-dst' + (item.idle ? ' mp-idle' : ''));
		setAttr(slot.rate, 'class', 'mp-fl-rate mp-mut mp-num' + (item.idle ? ' mp-idle' : ''));
		setText(slot.name, tail(item.name, 30));
		setText(slot.title, item.name);
		setText(slot.rate, (item.rest ? '' : flowStateLabel(item.kind) + ' · ') + formatRate(item.rate));
		setAttr(slot.rect, 'data-tip', '%s\n%s'.format(item.name, formatRate(item.rate)));
		return { item: item, top: top, kind: kind, widths: item.legs.map((rate) => sum > 0 ? nodeH * rate / sum : 0) };
	});
	const offsets = {};
	legs.forEach((leg, index) => {
		const target = st.legs[leg.id], height = widths.reduce((sum, entry) => sum + (entry ? entry.widths[index] : 0), 0),
		      shown = Math.max(height, 10);
		offsets[leg.id] = target.cy - height / 2;
		setAttr(target.node, 'y', (target.cy - shown / 2).toFixed(1));
		setAttr(target.node, 'height', shown.toFixed(1));
		setAttr(target.node, 'class', height > 0.5 ? 'mp-f-' + legColor(leg.id) : 'mp-lnode-off');
		setAttr(target.node, 'data-tip', _('leg%d: %s, copies and parity included').format(leg.id, formatRate(leg[direction])));
	});
	widths.forEach((entry, slotIndex) => {
		const slot = st.slots[slotIndex];
		let from = entry ? entry.top : 0;
		legs.forEach((leg, index) => {
			const band = slot.bands[leg.id], width = entry ? entry.widths[index] : 0;
			if (width <= 0.05) {
				setAttr(band, 'd', 'M0 0');
				band.removeAttribute('data-tip');
				return;
			}
			const a0 = from.toFixed(1), a1 = (from + width).toFixed(1), b0 = offsets[leg.id].toFixed(1), b1 = (offsets[leg.id] + width).toFixed(1);
			from += width;
			offsets[leg.id] += width;
			setAttr(band, 'd', 'M238 %sC%s %s %s %s %s %sL%s %sC%s %s %s %s 238 %sZ'.format(a0, bandMid, a0, bandMid, b0, legX, b0, legX, b1, bandMid, b1, bandMid, a1, a1));
			setAttr(band, 'class', 'mp-band mp-band-' + entry.kind);
			if (entry.kind === 'small')
				setAttr(band, 'fill', 'url(#mp-hatch)');
			else
				band.removeAttribute('fill');
			setAttr(band, 'data-tip', '%s → leg%d\n%s'.format(entry.item.name, leg.id, formatRate(entry.item.legs[index])) +
				(entry.kind === 'small' ? '\n' + _('sent on every leg carrying small flows') : ''));
		});
	});
	for (const leg of legs) {
		const target = st.legs[leg.id], ring = history.leg(leg.id), values = ring[direction], px = target.px, pr = target.pr;
		toggleClass(target.box, 'mp-sel', leg.id === ctx.page.selectedLeg);
		setAttr(target.g, 'aria-pressed', String(leg.id === ctx.page.selectedLeg));
		setPill(target.pill, target.pillText, leg, 'mp-');
		setRate(target.rx, leg.rx);
		setRate(target.tx, leg.tx);
		setText(target.rtt, leg.rtt == null ? '-' : (leg.rtt < 10 ? leg.rtt.toFixed(1) : leg.rtt.toFixed(0)));
		setText(target.loss, shortPercent(leg.loss));
		setText(target.carries, [ modeSummary(leg), leg.type, _('%d connections').format(leg.connections) ].filter(Boolean).join(' · '));
		setAttr(target.udp, 'class', udpLook(leg) === 'bad' ? 'mp-lbl mp-pt-bad' : 'mp-lbl');
		setText(target.udp, udpState(leg));
		setText(target.total, dataTotal(leg));
		setText(target.wire, wireTotal(leg));
		const path = sparkPath(values, px, target.cy + 52, 190, 24, niceCeiling(Math.max(1, ...values) * 1.05));
		setAttr(target.sparkArea, 'd', path.area);
		setAttr(target.sparkLine, 'd', path.line);
		setText(target.sparkLabel, direction === 'rx' ? _('Download, 60 s') : _('Upload, 60 s'));
		const real = ring.rtt.filter((value) => value != null), low = real.length ? Math.min(...real) : 0,
		      high = real.length ? Math.max(...real) : 1, span = Math.max(4, high - low), rttW = pr - px - 210;
		let d = '', pen = false;
		ring.rtt.forEach((value, index) => {
			if (value == null) {
				pen = false;
				return;
			}
			const x = px + 210 + rttW * (index + historyLength - ring.rtt.length) / (historyLength - 1), y = target.cy + 52 - 24 * (value - low) / span;
			d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
			pen = true;
		});
		setAttr(target.rttLine, 'd', d || 'M0 0');
		setText(target.rttRange, real.length ? '%s–%s'.format(formatLatency(low), formatLatency(high)) : '-');
		const key = ring.health.join(',');
		if (key !== target.stripKey) {
			target.stripKey = key;
			while (target.strip.lastChild && target.strip.lastChild.tagName !== 'title')
				target.strip.removeChild(target.strip.lastChild);
			const cell = (pr - px) / healthLength, offset = healthLength - ring.health.length;
			for (let i = 0; i < ring.health.length;) {
				let j = i;
				while (j < ring.health.length && ring.health[j] === ring.health[i])
					j++;
				svg('rect', { x: (px + (offset + i) * cell).toFixed(1), y: target.cy + 71, width: Math.max(1, (j - i) * cell).toFixed(1), height: 5, 'class': 'mp-hs-' + ring.health[i] }, target.strip);
				i = j;
			}
		}
	}
}

// In the order of the view switch; the first is the default.
const VIEWS = {
	flow: { label: () => _('Flow map'), build: buildFlowMap, update: updateFlowMap, frame: null },
	screen: { label: () => _('Control screen'), build: buildScreen, update: updateScreen, frame: frameScreen },
	schematic: { label: () => _('Schematic'), build: buildSchematic, update: updateSchematic, frame: null }
};

/* ========== shared lower sections ========== */

function buildChart(host, model) {
	const root = svg('svg', { viewBox: '0 0 600 214', 'class': 'mp-chart', role: 'img', 'aria-label': _('Speed of each leg over the last 60 seconds') }),
	      st = { down: {}, up: {} };
	svg('line', { x1: 8, x2: 500, y1: 16, y2: 16, 'class': 'mp-grid' }, root);
	svg('line', { x1: 8, x2: 500, y1: 83, y2: 83, 'class': 'mp-grid' }, root);
	svg('line', { x1: 8, x2: 500, y1: 194, y2: 194, 'class': 'mp-grid' }, root);
	const areas = svg('g', {}, root);
	model.legs.slice().reverse().forEach((leg) => {
		st.down[leg.id] = svg('path', { 'class': 'mp-area mp-f-' + legColor(leg.id) }, areas);
		st.up[leg.id] = svg('path', { 'class': 'mp-area mp-f-' + legColor(leg.id) }, areas);
	});
	svg('line', { x1: 8, x2: 500, y1: 150, y2: 150, 'class': 'mp-axis' }, root);
	st.top = svg('text', { x: 508, y: 20 }, root);
	st.mid = svg('text', { x: 508, y: 87 }, root);
	svg('text', { x: 508, y: 154, text: '0' }, root);
	st.upTop = svg('text', { x: 508, y: 198 }, root);
	svg('text', { x: 8, y: 211, text: _('60 s ago') }, root);
	svg('text', { x: 254, y: 211, 'text-anchor': 'middle', text: '30 s' }, root);
	svg('text', { x: 500, y: 211, 'text-anchor': 'end', text: _('now') }, root);
	host.appendChild(h('section', { 'class': 'mp-card' }, [
		h('h3', {}, [ _('Last 60 seconds'), h('small', {}, _('download above, upload below, each on its own scale')) ]),
		h('div', { 'class': 'mp-scroll' }, root),
		h('div', { 'class': 'mp-legend mp-legend-tight' }, model.legs.map((leg) =>
			h('span', {}, [ h('i', { 'class': 'mp-sw mp-sw-wide mp-bg-' + legColor(leg.id) }), 'leg%d %s'.format(leg.id, displayTag(leg.tag)) ])))
	]));
	return st;
}

function updateChart(st, ctx) {
	const history = ctx.history, length = history.agg.rx.length, legs = ctx.model.legs.filter((leg) => st.down[leg.id]),
	      base = 150, downH = 134, upH = 44, x = (index) => (8 + 492 * (index + historyLength - length) / (historyLength - 1)).toFixed(1);
	let maxDown = 0, maxUp = 0;
	for (let i = 0; i < length; i++) {
		maxDown = Math.max(maxDown, legs.reduce((sum, leg) => sum + aligned(history.leg(leg.id).rx, length, i), 0));
		maxUp = Math.max(maxUp, legs.reduce((sum, leg) => sum + aligned(history.leg(leg.id).tx, length, i), 0));
	}
	const scaleDown = niceCeiling(maxDown * 8 * 1.05) / 8, scaleUp = niceCeiling(maxUp * 8 * 1.05) / 8,
	      accDown = new Array(length).fill(0), accUp = new Array(length).fill(0);
	for (const leg of legs) {
		const ring = history.leg(leg.id);
		let top = '', bottom = '', upTop = '', upBottom = '';
		for (let i = 0; i < length; i++) {
			top += (i ? 'L' : 'M') + x(i) + ' ' + (base - (accDown[i] + aligned(ring.rx, length, i)) * downH / scaleDown).toFixed(1);
			upTop += (i ? 'L' : 'M') + x(i) + ' ' + (base + (accUp[i] + aligned(ring.tx, length, i)) * upH / scaleUp).toFixed(1);
		}
		for (let i = length - 1; i >= 0; i--) {
			bottom += 'L' + x(i) + ' ' + (base - accDown[i] * downH / scaleDown).toFixed(1);
			upBottom += 'L' + x(i) + ' ' + (base + accUp[i] * upH / scaleUp).toFixed(1);
			accDown[i] += aligned(ring.rx, length, i);
			accUp[i] += aligned(ring.tx, length, i);
		}
		setAttr(st.down[leg.id], 'd', length ? top + bottom + 'Z' : 'M0 0');
		setAttr(st.up[leg.id], 'd', length ? upTop + upBottom + 'Z' : 'M0 0');
	}
	setText(st.top, formatRate(scaleDown));
	setText(st.mid, formatRate(scaleDown / 2));
	setText(st.upTop, formatRate(scaleUp));
}

// Fixed rows: the list keeps its height whether it is full or empty.
function buildFlows(host, model) {
	const st = { rows: [] }, list = h('ol', { 'class': 'mp-flows' });
	for (let i = 0; i < flowRows; i++) {
		const up = h('span', { 'class': 'mp-chip' }), down = h('span', { 'class': 'mp-chip' }), destination = h('span', { 'class': 'mp-dst' }),
		      rx = { n: h('span', { 'class': 'mp-n' }), u: h('span', { 'class': 'mp-u' }) }, tx = { n: h('span', { 'class': 'mp-n' }), u: h('span', { 'class': 'mp-u' }) },
		      segments = model.legs.map((leg) => h('i', { 'class': 'mp-bg-' + legColor(leg.id) })), copy = h('i', { 'class': 'mp-cp' }),
		      count = h('span', { 'class': 'mp-xk' }), split = h('span', { 'class': 'mp-split' }, segments.concat([ copy ])),
		      row = h('li', { 'class': 'mp-flow' }, [ h('span', { 'class': 'mp-chips' }, [ up, down ]), destination,
			      h('span', { 'class': 'mp-rate mp-live' }, [ rx.n, rx.u ]), h('span', { 'class': 'mp-rate mp-live' }, [ tx.n, tx.u ]),
			      h('span', { 'class': 'mp-splitc' }, [ split, count ]) ]);
		list.appendChild(row);
		st.rows.push({ row: row, up: up, down: down, destination: destination, rx: rx, tx: tx, segments: segments, copy: copy, count: count, split: split });
	}
	st.empty = h('div', { 'class': 'mp-flows-empty', hidden: true }, _('No traffic in the latest sample.'));
	host.appendChild(h('section', { 'class': 'mp-card' }, [
		h('h3', {}, [ _('Fastest connections'), h('small', {}, _('by current speed; a connection that just went idle stays a few seconds')) ]),
		h('div', { 'class': 'mp-flow mp-flow-head', 'aria-hidden': 'true' }, [
			h('span', {}, '↑ ↓'), h('span', {}, _('Destination')), h('span', {}, _('Download')), h('span', {}, _('Upload')), h('span', {}, _('Legs'))
		]),
		h('div', { 'class': 'mp-flows-body' }, [ list, st.empty ])
	]));
	return st;
}

function updateFlows(st, ctx) {
	const model = ctx.model, flows = ctx.history.recentFlows(model).slice(0, flowRows);
	st.empty.hidden = flows.length > 0;
	st.rows.forEach((row, index) => {
		const flow = flows[index];
		row.row.style.visibility = flow ? '' : 'hidden';
		if (!flow)
			return;
		toggleClass(row.row, 'mp-flow-idle', !!flow.idle);
		setAttr(row.up, 'class', 'mp-chip mp-chip-' + flow.up);
		setText(row.up, flowStateLetter(flow.up));
		setAttr(row.up, 'title', _('Upload: %s').format(flowStateLabel(flow.up)) + (flow.bulkExits ? ' · ' + _('Became small again %d times').format(flow.bulkExits) : ''));
		setAttr(row.down, 'class', 'mp-chip mp-chip-' + flow.down);
		setText(row.down, flowStateLetter(flow.down));
		setAttr(row.down, 'title', _('Download: %s').format(flowStateLabel(flow.down)));
		setText(row.destination, flow.destination);
		setAttr(row.destination, 'title', '%s · #%s · %s · %s'.format(flow.destination, flow.id || '-', formatAge(flow.age), formatBytes(flow.total)));
		let parts = rateParts(flow.rx);
		setText(row.rx.n, parts[0]);
		setText(row.rx.u, parts[1]);
		parts = rateParts(flow.tx);
		setText(row.tx.n, parts[0]);
		setText(row.tx.u, parts[1]);
		const rates = model.legs.map((leg) => number(flow.legs[leg.id]?.rx)), sum = rates.reduce((a, b) => a + b, 0),
		      carrying = rates.filter((rate) => rate > 0).length;
		if (flow.down === 'small' && carrying > 1) {
			row.segments.forEach((segment) => setWidth(segment, 0));
			setWidth(row.copy, 1);
			setText(row.count, '×' + carrying);
		} else {
			setWidth(row.copy, 0);
			row.segments.forEach((segment, i) => setWidth(segment, sum > 0 ? rates[i] / sum : 0));
			setText(row.count, '');
		}
		setAttr(row.split, 'title', model.legs.map((leg) => {
			const rate = flow.legs[leg.id];
			return 'leg%d %s ↓%s ↑%s'.format(leg.id, rate?.present ? '' : _('(not attached)'), formatRate(rate?.rx), formatRate(rate?.tx));
		}).join('\n'));
	});
}

function meter(fraction, tone) {
	return { fraction: clamp(number(fraction), 0, 1), tone: tone || 'info' };
}

function lossTone(percent) {
	return percent < 5 ? 'good' : (percent < 20 ? 'warn' : 'bad');
}

// The leg details: four groups of rows, a value and, where it helps, a
// small bar against its limit or a coloured state.
function detailGroups(model, leg) {
	const raw = leg.raw, p = leg.path, timeout = model.timeout, stale = model.stale,
	      remoteSender = model.logical.remote_sender || {}, remote = remoteSender.updated_at ? remoteSender : null,
	      frames = raw.frames || {}, peak = raw.peak || {}, copies = raw.copy_cumulative || {}, cumulative = raw.cumulative || {},
	      udpCurrent = raw.udp_current || {}, udpCumulative = raw.udp_cumulative || {},
	      age = (milliseconds) => number(milliseconds) < 0 ? _('waiting for the first reply') : _('reply %s ago').format(formatSeconds(milliseconds)),
	      ageMeter = (milliseconds) => number(milliseconds) < 0 ? meter(1, 'bad') :
		      meter(number(milliseconds) / timeout, number(milliseconds) < timeout * 0.4 ? 'good' : (number(milliseconds) < timeout ? 'warn' : 'bad')),
	      healthyTotal = number(p.healthy_total_ms), unhealthyTotal = number(p.unhealthy_total_ms),
	      share = healthyTotal + unhealthyTotal > 0 ? healthyTotal / (healthyTotal + unhealthyTotal) : null,
	      probeRatio = number(raw.probe_sent) > 0 ? number(raw.probe_timeout) / number(raw.probe_sent) : null,
	      tcpTone = tcpLook(leg), udpTone = udpLook(leg);
	const health = [
		{ label: 'TCP', help: _('TCP health check of this leg: time since the last reply; the bar fills at the failover timeout.'),
		  value: !leg.hasPath ? '-' : (p.healthy === false ? _('unavailable') : _('healthy')) + ' · ' + age(p.tcp_reply_age_ms),
		  tone: tcpTone === 'idle' ? null : tcpTone, meter: leg.hasPath ? ageMeter(p.tcp_reply_age_ms) : null },
		{ label: 'UDP', help: _('The same over UDP. TCP on the leg is judged separately.'),
		  value: !leg.hasPath ? '-' : (p.udp_capable === false ? _('TCP-only node') : (p.udp_healthy ? _('healthy') : _('unavailable')) + ' · ' + age(p.udp_reply_age_ms)),
		  tone: udpTone === 'idle' ? null : udpTone, meter: leg.hasPath && p.udp_capable !== false ? ageMeter(p.udp_reply_age_ms) : null },
		{ label: _('UDP check loss'), help: _('UDP health checks on this leg that went unanswered within the failover timeout: the round-trip loss of small datagrams. Recent: the last 64 checks, about a minute; checks run four times as often while a reply is overdue.'),
		  value: number(p.udp_probes) > 0 ? '%s %s (%d/%d) · %s %s'.format(_('recent'), formatPercent(p.udp_probes_recent_lost, p.udp_probes_recent),
			  number(p.udp_probes_recent_lost), number(p.udp_probes_recent), _('since start'), formatPercent(p.udp_probes_lost, p.udp_probes)) : '-',
		  meter: leg.loss == null ? null : meter(leg.loss / 50, lossTone(leg.loss)) },
		...(leg.datagramLoss ? [ { label: _('Datagram loss'), help: _('One-way loss of this router\'s small-flow datagrams on this leg: from their acknowledgements, or estimated from the UDP checks until there are some. Error correction gives each leg parity by it.'),
		  value: (leg.datagramLoss.source === 'ack' ? _('%s (from acknowledgements)') : _('%s (estimated from checks)')).format(leg.datagramLoss.percent.toFixed(1) + '%'),
		  meter: meter(leg.datagramLoss.percent / 50, lossTone(leg.datagramLoss.percent)) } ] : []),
		{ label: _('Healthy / unhealthy time'), help: _('TCP health since sing-box started: time healthy · time unhealthy, the wait for the first reply included · healthy share.'),
		  value: recoveryHealthTotals(p), meter: share == null ? null : meter(share, share >= 0.99 ? 'good' : (share >= 0.95 ? 'warn' : 'bad')) },
		{ label: _('Times unavailable'), help: _('Since sing-box started: how often TCP checks on this leg went unanswered past the failover timeout, the latest outage, and the same count for UDP.'),
		  value: '%s · %s %d'.format(recoveryOutages(p), 'UDP', number(p.udp_unavailable_count)), tone: number(p.unavailable_count) > 0 ? 'warn' : null },
		{ label: _('Healthy for'), help: _('How long TCP checks have been answered in a row.'),
		  value: number(p.stable_ms) > 0 ? formatAge(number(p.stable_ms) / 1000) : '-' }
	];
	const delay = [
		{ label: _('UDP RTT'), help: _('Round trip of the UDP health checks. The leg with the shortest one among those carrying all flows carries bulk UDP.'),
		  value: number(p.udp_rtt_us) ? formatLatency(number(p.udp_rtt_us) / 1000) : '-' },
		...(leg.datagramRTT != null ? [ { label: _('Datagram RTT'), help: _('Round trip of small-flow datagrams on this leg as this router measures it from their acknowledgements, and its variation. With error correction, each upload batch\'s data shards go on the leg with the shortest one.'),
		  value: formatLatency(leg.datagramRTT) + (number(p.datagram_rttvar_ms) > 0 ? ' ± ' + formatLatency(p.datagram_rttvar_ms) : '') } ] : []),
		{ label: _('Ping RTT (active flows)'), help: _('Round trips of the pings that active connections send on this leg, queueing in the node included. The bar spans the range; the mark is the average.'),
		  value: number(raw.rtt_samples) || number(raw.rtt_latest_ms) ? '%s · %s %s · %s %s'.format(formatLatency(raw.rtt_latest_ms), _('average'), formatLatency(raw.rtt_average_ms), _('jitter'), formatLatency(raw.rtt_jitter_ms)) : '-',
		  range: number(raw.rtt_max_ms) > 0 ? { low: number(raw.rtt_min_ms), high: number(raw.rtt_max_ms), mark: number(raw.rtt_average_ms) } : null },
		{ label: _('Ping timeouts (active flows)'), help: _('Pings of active connections on this leg: sent · timed out · share timed out.'),
		  value: '%s %d · %s %d · %s'.format(_('sent'), number(raw.probe_sent), _('timeouts'), number(raw.probe_timeout), formatPercent(raw.probe_timeout, raw.probe_sent)),
		  meter: probeRatio == null ? null : meter(probeRatio * 2, lossTone(probeRatio * 100)) },
		{ label: _('Server\'s rate estimate'), help: _('The server\'s delivery-rate estimates of the connections sending on this leg, added up.'),
		  value: formatRemote(remote, number(raw.remote_delivery_bytes_per_second) > 0 ? '%s · %s %s–%s'.format(formatRate(raw.remote_delivery_bytes_per_second), 'RTT',
			  formatLatency(raw.remote_delivery_rtt_min_ms), formatLatency(raw.remote_delivery_rtt_max_ms)) : _('Waiting for a sample'), stale) }
	];
	const transfer = [
		{ label: _('Speed / peak'), help: _('Current speed on this leg; the bar fills at its highest one-second speed since sing-box started.'),
		  value: '↓ %s · ↑ %s'.format(formatRate(leg.rx), formatRate(leg.tx)), meter: leg.peakRx > 0 ? meter(leg.rx / leg.peakRx) : null },
		{ label: _('Peak 1-second speed'), help: _('Highest one-second speed since sing-box started.'),
		  value: '↓ %s · ↑ %s'.format(formatRate(peak.rx_bytes_per_second), formatRate(peak.tx_bytes_per_second)) },
		{ label: _('In flight / limit') + ' ↑', help: _('Bytes this router sent on this leg that wait for acknowledgement · the most this leg may hold.'),
		  value: '%s / %s'.format(formatBytes(raw.outstanding_bytes), formatBytes(raw.pipeline_limit_bytes)),
		  meter: number(raw.pipeline_limit_bytes) > 0 ? meter(number(raw.outstanding_bytes) / number(raw.pipeline_limit_bytes)) : null },
		{ label: _('In flight / limit') + ' ↓', help: _('The same for downloads, as the server reports it.'),
		  value: formatRemote(remote, '%s / %s'.format(formatBytes(raw.remote_outstanding_bytes), formatBytes(raw.remote_pipeline_limit_bytes)), stale),
		  meter: remote && number(raw.remote_pipeline_limit_bytes) > 0 ? meter(number(raw.remote_outstanding_bytes) / number(raw.remote_pipeline_limit_bytes)) : null },
		{ label: _('Writer queue') + ' ↑', help: _('Bytes queued for this leg\'s writer, waiting to go to the node; the bar fills at the peak.'),
		  value: '%s (%s %s)'.format(formatBytes(raw.backlog_bytes), _('peak'), formatBytes(raw.peak_backlog_bytes)),
		  meter: number(raw.peak_backlog_bytes) > 0 ? meter(number(raw.backlog_bytes) / number(raw.peak_backlog_bytes)) : null },
		{ label: _('Writer queue') + ' ↓', help: _('The same at the server.'),
		  value: formatRemote(remote, '%s (%s %s)'.format(formatBytes(raw.remote_backlog_bytes), _('peak'), formatBytes(raw.remote_peak_backlog_bytes)), stale),
		  meter: remote && number(raw.remote_peak_backlog_bytes) > 0 ? meter(number(raw.remote_backlog_bytes) / number(raw.remote_peak_backlog_bytes)) : null },
		{ label: _('Writer state'), help: _('Each direction: bytes held by the writers / longest time a write has been blocked now.'),
		  value: '↑ %s / %s · ↓ %s'.format(formatBytes(raw.writing_bytes), formatDuration(raw.write_blocked_ms),
			  formatRemote(remote, '%s / %s'.format(formatBytes(raw.remote_writing_bytes), formatDuration(raw.remote_write_blocked_ms)), stale)),
		  tone: number(raw.write_blocked_ms) > 1000 || number(raw.remote_write_blocked_ms) > 1000 ? 'warn' : null },
		{ label: _('Frames'), help: _('Frames sent and received on this leg; window feedback frames among them.'),
		  value: _('TX %d · RX %d').format(number(frames.tx), number(frames.rx)) + ' · ' + _('Feedback frames') + ' ' + _('TX %d · RX %d').format(number(raw.feedback_frames_sent), number(raw.feedback_frames_received)) },
		{ label: _('Joins and dials'), help: _('Since sing-box started: times this leg joined a connection · dials · failures the server reported.'),
		  value: '%s %d · %s %d · %s %s'.format(_('joins'), number(raw.join_count), _('dials'), number(raw.attempt_count), _('failures at the server'), formatRemote(remoteSender, String(number(raw.remote_failure_count)), stale)) }
	];
	const udp = [
		{ label: _('UDP traffic'), help: _('UDP relayed on this leg now: download · upload.'),
		  value: '↓ %s · ↑ %s'.format(formatRate(udpCurrent.rx_bytes_per_second), formatRate(udpCurrent.tx_bytes_per_second)) },
		{ label: _('UDP since start'), help: _('UDP relayed on this leg since sing-box started: download · upload · copies of small associations sent.'),
		  value: '↓ %s · ↑ %s · %s'.format(formatBytes(udpCumulative.rx_bytes), formatBytes(udpCumulative.tx_bytes), _('copies sent %s').format(formatBytes(raw.udp_copy_tx_bytes))) },
		{ label: _('UDP queue drops'), help: _('Datagrams dropped because this leg\'s send queue was full.'),
		  value: String(number(raw.udp_queue_drops)), tone: number(raw.udp_queue_drops) > 0 ? 'bad' : null }
	];
	if (number(raw.udp_rx_copies) > 0)
		udp.push({ label: _('UDP copies received'), help: _('Relayed UDP fragments received on this leg, copies of small associations included, and how many of them arrived first. The leg that is first most often carries the small UDP flows.'),
			value: _('%s received · %s first (%s)').format(number(raw.udp_rx_copies), number(raw.udp_rx_first), formatPercent(raw.udp_rx_first, raw.udp_rx_copies)),
			meter: meter(number(raw.udp_rx_first) / number(raw.udp_rx_copies)) });
	if (number(raw.datagram_rx_bytes) > 0)
		udp.push({ label: _('Datagrams received'), help: _('Small-flow datagrams (experimental): TCP data received on this leg as UDP datagrams, parity aside, and the part that arrived first, ahead of the other legs, resends and parity.'),
			value: _('%s received · %s new (%s)').format(formatBytes(raw.datagram_rx_bytes), formatBytes(raw.datagram_used_bytes), formatPercent(raw.datagram_used_bytes, raw.datagram_rx_bytes)),
			meter: meter(number(raw.datagram_used_bytes) / number(raw.datagram_rx_bytes)) });
	if (leg.fecRole)
		udp.push({ label: _('Error correction') + ' ↑', help: _('What this leg takes of each upload batch with error correction, by the rule this router applies: the data shards go on the leg with the shortest datagram round trip among those whose UDP works and that carry small flows; every other one takes parity, a batch\'s worth without loss and more with it, so that it alone would complete the batch; a leg losing more than 60% takes one parity shard per batch. Downloads follow the same rule with the server\'s measurements.'),
			value: fecRoleLabel(leg.fecRole), tone: leg.fecRole === 'data' || leg.fecRole === 'data-parity' ? 'good' : null });
	udp.push({ label: _('Copies'), help: _('Copies of small flows within this leg\'s traffic: downloads are copies the server sent, uploads those this router sent.'),
		value: '↓ %s · ↑ %s'.format(copyShare(copies.rx_bytes, cumulative.rx_bytes), copyShare(copies.tx_bytes, cumulative.tx_bytes)),
		meter: number(cumulative.rx_bytes) > 0 ? meter(number(copies.rx_bytes) / number(cumulative.rx_bytes)) : null });
	udp.push({ label: _('Data since start'), help: dataHelp(),
		value: '↓ %s · ↑ %s'.format(formatBytes(cumulative.rx_bytes), formatBytes(cumulative.tx_bytes)) });
	if (raw.wire_cumulative)
		udp.push({ label: _('All bytes since start'), help: wireHelp(),
			value: '↓ %s · ↑ %s'.format(formatBytes(raw.wire_cumulative.rx_bytes), formatBytes(raw.wire_cumulative.tx_bytes)) });
	if (raw.remote_last_failure_stage)
		udp.push({ label: _('Latest failure at the server'), help: _('The stage of the latest failure the server reported for an active connection.'),
			value: formatRemote(remote, legEventStageLabel(raw.remote_last_failure_stage), stale), tone: 'warn' });
	return [ [ _('Health'), health ], [ _('Delay'), delay ], [ _('Transfer'), transfer ], [ _('UDP and copies'), udp ] ];
}

function buildDetail(host, model, page) {
	const st = { title: h('h3'), sub: h('span', { 'class': 'mp-detail-sub' }), tabs: {}, groups: [], eventBox: h('div'), eventKey: null };
	const tabs = h('div', { 'class': 'mp-seg', role: 'group', 'aria-label': _('Leg') }, model.legs.map((leg) => {
		const button = h('button', { type: 'button', click: () => page.selectLeg(leg.id) }, 'leg%d'.format(leg.id));
		st.tabs[leg.id] = button;
		return button;
	}));
	const grid = h('div', { 'class': 'mp-det-grid mp-live' });
	for (let i = 0; i < 4; i++) {
		const title = h('h4'), body = h('div');
		grid.appendChild(h('div', { 'class': 'mp-det-group' }, [ title, body ]));
		st.groups.push({ title: title, body: body, rows: [], signature: null });
	}
	host.appendChild(h('section', { 'class': 'mp-card' }, [ h('div', { 'class': 'mp-detail-head' }, [ st.title, st.sub, tabs ]), grid, st.eventBox ]));
	return st;
}

function updateDetail(st, ctx) {
	const model = ctx.model, page = ctx.page, leg = model.legs.find((item) => item.id === page.selectedLeg) || model.legs[0], look = legLook(leg);
	setText(st.title, 'leg%d · %s'.format(leg.id, displayTag(leg.tag)));
	setText(st.sub, [ leg.type || '-', modeSummary(leg), look[0] ].concat(leg.raw.udp_up ? [ _('bulk UDP upload') ] : [], leg.raw.udp_down ? [ _('bulk UDP download') ] : []).join(' · '));
	for (const id in st.tabs)
		setAttr(st.tabs[id], 'aria-pressed', String(Number(id) === leg.id));
	detailGroups(model, leg).forEach((group, index) => {
		const target = st.groups[index], rows = group[1], signature = rows.map((row) => row.label).join('\n');
		setText(target.title, group[0]);
		if (target.signature !== signature) {
			target.signature = signature;
			target.body.replaceChildren();
			target.rows = rows.map((row) => {
				const label = h('span', { 'class': 'mp-det-l', title: row.help }, row.label), value = h('span', { 'class': 'mp-det-v' }),
				      bar = h('i'), range = h('i'), mark = h('b'),
				      gauge = h('span', { 'class': 'mp-det-m' }, [ h('span', { 'class': 'mp-meter' }, bar), h('span', { 'class': 'mp-range' }, [ range, mark ]) ]);
				target.body.appendChild(h('div', { 'class': 'mp-det-row' }, [ label, gauge, value ]));
				return { value: value, gauge: gauge, bar: bar, range: range, mark: mark };
			});
		}
		rows.forEach((row, i) => {
			const item = target.rows[i];
			setText(item.value, row.value);
			setAttr(item.value, 'title', row.value);
			setAttr(item.value, 'class', 'mp-det-v' + (row.tone ? ' mp-tone-' + row.tone : ''));
			item.gauge.firstChild.hidden = !row.meter;
			item.gauge.lastChild.hidden = !row.range;
			if (row.meter) {
				setWidth(item.bar, row.meter.fraction);
				setAttr(item.bar, 'class', 'mp-m-' + row.meter.tone);
			}
			if (row.range) {
				const scale = niceCeiling(row.range.high * 1.2);
				item.range.style.left = (row.range.low / scale * 100).toFixed(1) + '%';
				item.range.style.width = (Math.max(2, (row.range.high - row.range.low) / scale * 100)).toFixed(1) + '%';
				item.mark.style.left = (row.range.mark / scale * 100).toFixed(1) + '%';
			}
		});
	});
	const raw = leg.raw, key = visibleLegEvent(model.tag, raw) ? model.tag + '|' + leg.id + '|' + legEventSignature(raw) : '';
	if (key !== st.eventKey) {
		st.eventKey = key;
		st.eventBox.replaceChildren();
		if (key)
			st.eventBox.appendChild(renderLegEvent(model.tag, raw, () => { st.eventKey = null; page.refreshView(); }));
	}
}

function params(dl, entries) {
	const signature = entries.map((entry) => entry[0]).join('\n');
	if (dl.mpSignature !== signature) {
		dl.mpSignature = signature;
		dl.replaceChildren();
		dl.mpValues = entries.map((entry) => {
			dl.appendChild(h('dt', { title: entry[2] || null }, entry[0]));
			const value = h('dd');
			dl.appendChild(value);
			return value;
		});
	}
	entries.forEach((entry, index) => setText(dl.mpValues[index], entry[1]));
}

function connectionEntries(model) {
	const logical = model.logical, stale = model.stale, udp = logical.udp || {},
	      localSender = logical.local_sender || {}, remoteSender = logical.remote_sender || {};
	return [
		[ _('Upload'), stateCounts(logical.upload_states) + (stale ? _(' (stale)') : ''), _('Current TCP connections by the state of their upload: small (sent on every leg carrying small flows), bulk (spread over the legs carrying all flows) or failover (carried by another kind of leg while the usual ones are unavailable).') ],
		[ _('Download'), stateCounts(logical.download_states) + (stale ? _(' (stale)') : ''), _('The same for downloads, as the server reports it; Unknown while a report is missing or stale.') ],
		[ _('UDP associations'), udp.direct ? _('%d · direct through a node (the server\'s UDP port is unreachable)').format(number(udp.associations)) :
			_('%d · upload small %d · bulk %d').format(number(udp.associations), number(udp.small_up), number(udp.bulk_up)),
			_('Relayed UDP associations. A small one sends every datagram on every leg carrying small flows; a bulk one uses the leg chosen for bulk UDP. While the server\'s UDP port is unreachable on every leg (since start, or no reply for two failover timeouts), new UDP associations go directly through a node, without failover.') ],
		[ _('Became bulk'), '%s %d / %d · %s %s'.format(_('Upload'), number(localSender.bulk_entries), number(localSender.bulk_exits),
			_('Download'), formatRemote(remoteSender, '%d / %d'.format(number(remoteSender.bulk_entries), number(remoteSender.bulk_exits)), stale)),
			_('Since sing-box started, each direction: flows that became bulk / bulk flows that became small again (with that option enabled).') ],
		[ _('Latest upload to become bulk'), bulkDescription(logical.last_bulk), _('Why this router\'s latest flow became bulk: it sent faster than the small flow rate, or it backlogged on its legs.') ],
		[ _('Connections since start'), String(number(logical.connections_total)), _('TCP connections opened since sing-box started.') ]
	];
}

function policyEntries(model) {
	const node = model.node, parameters = node.parameters || {}, recovery = model.recovery;
	return [
		[ _('Small flow rate'), number(parameters.small_flow_mbps) ? parameters.small_flow_mbps + ' Mbps' : _('0: every flow is bulk'), _('Below this rate, per connection and direction, a flow is small.') ],
		[ _('Bulk flows become small again'), parameters.bulk_fallback ? _('Enabled') : _('Disabled'), _('When enabled, a bulk flow that slows down becomes small again.') ],
		[ _('Server protocol'), serverProtocol(node.server_protocol), _('Multipath protocol version of the server; this client runs v17.') ],
		[ _('Health checks'), '%s · %s'.format(formatDuration(recovery.failover_timeout_ms), formatDuration(recovery.failback_delay_ms)), _('Failover timeout: time without a reply before a leg is unavailable · longest stability period before a failed leg is used again. TCP and UDP are judged separately.') ],
		[ _('New connections start on'), recovery.tcp_mask ? 'leg%d'.format(number(recovery.create_leg)) : _('Unavailable'), _('A new connection starts on the leg with the shortest round trip among those carrying all uploads and joins the other legs at once; legs that are backups in both directions join when needed.') ],
		[ _('Bulk UDP'), number(recovery.udp_mask) ? '%s leg%d · %s leg%d'.format(_('Upload'), number(recovery.udp_up), _('Download'), number(recovery.udp_down)) : _('No leg relays UDP'), _('The leg each direction sends bulk UDP on: the one with the shortest UDP round trip among the legs carrying all flows of that direction. It changes to a clearly faster leg, or when the leg fails.') ],
		[ _('Multipath early write'), node.tcp_fast_open ? _('Enabled') : _('Disabled'), _('The Multipath handshake travels with the first data.') ],
		[ _('Frame size'), formatBytes(parameters.frame_size), _('Largest payload of a data frame, both directions.') ],
		[ _('Handshake timeout'), formatDuration(parameters.handshake_timeout_ms), _('Longest time a leg handshake may take.') ]
	];
}

function diagnosticEntries(model) {
	const node = model.node, logical = model.logical, stale = model.stale, parameters = node.parameters || {}, memory = node.memory || {},
	      localSender = logical.local_sender || {}, remoteSender = logical.remote_sender || {}, remote = remoteSender.updated_at ? remoteSender : null,
	      ceiling = (requested, effective) => number(requested) ? formatBytes(requested) : _('Automatic') + (effective == null ? '' : ' (%s)'.format(formatBytes(effective)));
	const entries = [
		[ _('Copies'), '%s %s · %s %s'.format(_('Download'), copyShare(logical.copy_cumulative?.rx_bytes, model.agg.legTotal[1]), _('Upload'), copyShare(logical.copy_cumulative?.tx_bytes, model.agg.legTotal[0])),
			_('Copies of small flows within the legs\' traffic: downloads are copies the server sent, uploads those this router sent.') ],
		[ _('Peak 1-second speed'), '↓ %s · ↑ %s'.format(formatRate(logical.peak?.rx_bytes_per_second), formatRate(logical.peak?.tx_bytes_per_second)), _('Highest one-second speed of all connections together since sing-box started.') ],
		[ _('Traffic since start'), '↓ %s · ↑ %s'.format(formatBytes(logical.cumulative?.rx_bytes), formatBytes(logical.cumulative?.tx_bytes)), _('Traffic of all connections since sing-box started, each byte counted once.') ]
	];
	if (logical.datagrams) {
		const dg = logical.datagrams, parity = (bytes) => number(bytes) > 0 ? ' + ' + _('%s parity').format(formatBytes(bytes)) : '';
		entries.push([ _('Small-flow datagrams'), '%s %s%s · %s %s%s'.format(_('Download'), _('%s, new %s').format(formatBytes(dg.rx_bytes), formatPercent(dg.used_bytes, dg.rx_bytes)), parity(dg.parity_rx_bytes),
			_('Upload'), formatBytes(dg.tx_bytes), parity(dg.parity_bytes)), _('Small-flow datagrams (experimental): TCP data sent as UDP datagrams. Download: received by this router, and the share that arrived first. Upload: sent by this router, every leg and resend counted. Parity of error correction is listed separately.') ]);
		entries.push([ _('Datagram acknowledgements'), '↓ %s · ↑ %s'.format(formatBytes(dg.ack_rx_bytes), formatBytes(dg.ack_tx_bytes)),
			_('Small-flow datagrams (experimental): acknowledgement datagram payloads received from the server (↓) and sent by this router across all legs (↑), carrying cumulative ACK, SACK ranges and per-leg packet-number bitmaps.') ]);
	}
	if (model.fec)
		entries.push([ _('Error correction') + ' ↑', _('data shards: %s').format('leg%d'.format(model.fec.data)) +
			(model.fec.parity.length ? ' · ' + _('parity: %s').format(model.fec.parity.map((id) => 'leg%d'.format(id)).join(', ')) : ''),
			_('Error correction of this router\'s uploads: the leg that takes each batch\'s data shards now, and the legs that take its parity. The server decides downloads by the same rule with its own measurements.') ]);
	return entries.concat([
		[ _('Unsent data: ceiling · current'), '%s · %s'.format(formatBytes(parameters.queue_bytes), number(localSender.unsent_limit_bytes) ? formatBytes(localSender.unsent_limit_bytes) : '-'),
			_('Data waiting to be assigned to a leg. The current limit follows the delivery rate of the carrying legs (about 10 ms of data, at least 1 MiB); shown is the largest among open connections.') ],
		[ _('Send history: ceiling · current'), '%s · %s %s · %s %s'.format(ceiling(parameters.send_buffer_bytes, parameters.upload_send_buffer_bytes),
			_('Upload'), number(localSender.history_limit_bytes) ? formatBytes(localSender.history_limit_bytes) : '-',
			_('Download'), formatRemote(remote, number(remoteSender.history_limit_bytes) ? formatBytes(remoteSender.history_limit_bytes) : '-', stale)),
			_('Bytes each sender keeps until they are acknowledged. The current limit is about twice the bandwidth-delay product, within the sender\'s fair share of memory.') ],
		[ _('Receive window: ceiling · fair share'), '%s · %s'.format(ceiling(parameters.receive_window_bytes, parameters.download_receive_window_bytes), formatBytes(memory.receive_share_bytes)),
			_('Window of each receiver. The fair share is what each connection may use when this router\'s memory is divided by demand.') ],
		[ _('Path stall timeout floor'), parameters.path_stall_timeout_min_ms ? formatDuration(parameters.path_stall_timeout_min_ms) : _('Adaptive'), _('Lower bound of the stall detection.') ],
		[ _('Connection send history'), '%s %s (%s %s) · %s %s'.format(_('Upload'), formatBytes(localSender.replay_bytes), _('peak'), formatBytes(localSender.replay_peak_bytes),
			_('Download'), formatRemote(remote, '%s (%s %s)'.format(formatBytes(remoteSender.replay_bytes), _('peak'), formatBytes(remoteSender.replay_peak_bytes)), stale)),
			_('Each direction: bytes accepted and waiting for acknowledgement, all active connections together.') ],
		[ _('Resends'), '%s %s / %d / %d · %s %s'.format(_('Upload'), formatBytes(localSender.fallback_bytes), number(localSender.fallback_frames), number(localSender.replay_timeouts),
			_('Download'), formatRemote(remoteSender, '%s / %d / %d'.format(formatBytes(remoteSender.fallback_bytes), number(remoteSender.fallback_frames), number(remoteSender.replay_timeouts)), stale)),
			_('Each direction, since sing-box started: bytes resent / ranges resent / leg stalls detected.') ],
		[ _('Early resends: idle leg / tail'), '%s %d · %d (%s) · %s %s'.format(_('Upload'), number(localSender.opportunistic_reinjections), number(localSender.tail_reinjections), formatBytes(localSender.tail_reinjection_bytes),
			_('Download'), formatRemote(remoteSender, '%d · %d (%s)'.format(number(remoteSender.opportunistic_reinjections), number(remoteSender.tail_reinjections), formatBytes(remoteSender.tail_reinjection_bytes)), stale)),
			_('Each direction: head data resent on an idle leg · data resent at the end of a transfer (bytes).') ],
		[ _('Waits for send capacity'), '%s %d / %s · %s %s'.format(_('Upload'), number(localSender.backpressure_events), formatDuration(localSender.backpressure_duration_ms),
			_('Download'), formatRemote(remoteSender, '%d / %s'.format(number(remoteSender.backpressure_events), formatDuration(remoteSender.backpressure_duration_ms)), stale)),
			_('Each direction: number of waits / total wait time.') ],
		[ _('Reorder buffer'), '%s / %d (%s %s / %d)'.format(formatBytes(logical.reorder_bytes), number(logical.reorder_pages), _('peak flow'), formatBytes(logical.reorder_peak_bytes), number(logical.reorder_peak_pages)),
			_('Data that arrived out of order: bytes / 16 KiB pages.') ],
		[ _('Memory usage'), '%s %s / %s / %s · %s %s'.format(_('This router'), formatBytes(memory.used_bytes), formatBytes(memory.peak_used_bytes), formatBytes(memory.limit_bytes),
			_('Server'), formatRemote(remote, '%s / %s'.format(formatBytes(remoteSender.memory_used_bytes), formatBytes(remoteSender.memory_peak_used_bytes)), stale)),
			_('This router: current / peak / limit; the server: current / peak.') ],
		[ _('Memory pressure'), '%s %s / %d / %d · %s %s'.format(_('This router'), memory.pressure ? _('Under pressure') : _('Normal'), number(memory.pressure_events), number(memory.backpressure_events),
			_('Server'), formatRemote(remote, '%s / %d / %d'.format(remoteSender.memory_pressure ? _('Under pressure') : _('Normal'), number(remoteSender.memory_pressure_events), number(remoteSender.memory_backpressure_events)), stale)),
			_('Each side: state / times under pressure / waits for memory.') ],
		[ _('Server reports'), !remoteSender.available ? _('Unavailable') :
			(stale || remoteSender.stale ? _('Stale') : (remoteSender.updated_at ? _('Fresh') : _('Totals of closed connections'))) + (remoteSender.updated_at ? ' · ' + formatTime(remoteSender.updated_at) : ''),
			_('Whether the server\'s reports arrive, and how recent they are.') ]
	]);
}

function buildSections(host, model, page) {
	const st = {};
	const section = (key, title, note, body) => {
		const open = page.openSections[key] != null ? page.openSections[key] : false;
		host.appendChild(h('details', { 'class': 'mp-section', open: open ? '' : null, toggle: (event) => { page.openSections[key] = event.currentTarget.open; } }, [
			h('summary', { 'class': 'mp-section-title' }, [ title, note ? h('small', {}, note) : null ]),
			h('div', { 'class': 'mp-section-body' }, body)
		]));
	};
	st.connections = h('dl', { 'class': 'mp-params' });
	st.policy = h('dl', { 'class': 'mp-params' });
	st.diagnostics = h('dl', { 'class': 'mp-params' });
	st.events = h('ol', { 'class': 'mp-events' });
	st.modes = h('tbody');
	section('connections', _('Connections'), _('states and counts'), st.connections);
	section('policy', _('Policy'), _('leg modes and settings'), [
		h('table', { 'class': 'mp-mode-table' }, [ h('thead', {}, h('tr', {}, [ h('th', {}, _('Leg')), h('th', {}, _('Upload')), h('th', {}, _('Download')) ])), st.modes ]),
		st.policy
	]);
	section('diagnostics', _('Diagnostics'), _('all other counters'), st.diagnostics);
	section('events', _('Events'), _('health changes since this page opened'), st.events);
	return st;
}

function updateSections(st, ctx) {
	const model = ctx.model;
	params(st.connections, connectionEntries(model));
	params(st.policy, policyEntries(model));
	params(st.diagnostics, diagnosticEntries(model));
	const modes = model.legs.filter((leg) => leg.present).map((leg) => [ 'leg%d · %s'.format(leg.id, displayTag(leg.tag)), modeLabel(leg.uploadMode), modeLabel(leg.downloadMode) ]),
	      modeKey = JSON.stringify(modes);
	if (st.modeKey !== modeKey) {
		st.modeKey = modeKey;
		st.modes.replaceChildren(...modes.map((row) => h('tr', {}, row.map((cell) => h('td', {}, cell)))));
	}
	const events = ctx.history.events.slice(0, 12), eventKey = events.map((event) => event.at + event.text).join('|');
	if (st.eventKey !== eventKey) {
		st.eventKey = eventKey;
		st.events.replaceChildren(...(events.length ? events.map((event) => h('li', {}, [
			h('time', {}, formatClock(event.at)), h('span', {}, 'leg%d'.format(event.leg)), h('span', { 'class': 'mp-ev-' + event.level }, event.text)
		])) : [ h('li', {}, [ h('span'), h('span'), h('span', {}, _('No events since this page opened')) ]) ]));
	}
}

/* ========== page ========== */

function normalizeDocuments(result) {
	const documents = Array.isArray(result?.nodes) ? result.nodes : [];
	return documents.filter((document) => document?.schema_version === 6 && document?.node)
		.sort((left, right) => String(left.node.tag).localeCompare(String(right.node.tag)));
}

return view.extend({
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
		this.error = null;
		this.histories = {};
		this.openSections = this.openSections || {};
		this.flowDirection = this.flowDirection || 'rx';
		this.selectedLeg = this.selectedLeg || 0;
		this.selectedFlow = this.selectedFlow || '';
		const stored = storageGet(viewStorageKey);
		this.mode = VIEWS[stored] ? stored : Object.keys(VIEWS)[0];
		this.shapes = {};
		this.root = h('div', { 'class': 'mp-page' });
		this.buildFrame();
		this.renderStatus();
		poll.add(() => callMultipathStatus().then((next) => {
			this.result = next;
			this.error = null;
			this.renderStatus();
		}).catch((err) => {
			this.error = err;
			this.renderStatus();
		}), 1);
		this.animate();
		return h('div', {}, [ h('style', {}, css), this.root ]);
	},

	buildFrame() {
		this.mpTitle = h('h2', {}, _('Multipath Status'));
		this.mpState = h('span', { 'class': 'mp-state', hidden: true });
		this.mpMeta = h('div', { 'class': 'mp-meta' });
		this.modeButtons = {};
		const modes = h('div', { 'class': 'mp-seg', role: 'group', 'aria-label': _('View') }, Object.keys(VIEWS).map((key) => {
			const button = h('button', { type: 'button', 'aria-pressed': String(key === this.mode), click: () => this.setMode(key) }, VIEWS[key].label());
			this.modeButtons[key] = button;
			return button;
		}));
		this.mpSelect = h('select', { id: 'mp-node-selector', change: (event) => {
			this.selectedTag = event.target.value;
			this.renderStatus();
		} });
		this.mpSelector = h('div', { 'class': 'mp-selector' }, [ h('label', { 'for': 'mp-node-selector' }, _('Multipath outbound')), this.mpSelect ]);
		this.mpNotices = h('div');
		this.mpBody = h('div', { 'class': 'mp-body' });
		this.mpMain = h('div');
		this.mpLower = h('div', { 'class': 'mp-body' });
		this.mpEmpty = h('div', { 'class': 'mp-empty' }, _('No Multipath status to show.'));
		this.mpBody.appendChild(this.mpMain);
		this.mpBody.appendChild(this.mpLower);
		this.root.appendChild(h('div', { 'class': 'mp-toolbar' }, [ h('div', {}, [ h('div', { 'class': 'mp-title' }, [ this.mpTitle, this.mpState ]), this.mpMeta ]), h('div', { 'class': 'mp-controls' }, [ modes, this.mpSelector ]) ]));
		this.root.appendChild(this.mpNotices);
		this.root.appendChild(this.mpEmpty);
		this.root.appendChild(this.mpBody);
		this.watchWidth();
	},

	// The width the diagrams are drawn at: their card's, at least 1000.
	viewWidth() {
		const width = Math.floor(number(this.mpMain.clientWidth) - 2);
		return width > 1000 ? width : 1000;
	},

	watchWidth() {
		if (this.mpWatcher || typeof ResizeObserver !== 'function')
			return;
		this.mpWatcher = new ResizeObserver(() => {
			if (this.ctx && Math.abs(this.viewWidth() - this.mainWidth) >= 8)
				this.renderStatus();
		});
		this.mpWatcher.observe(this.mpMain);
	},

	setMode(mode) {
		if (!VIEWS[mode] || mode === this.mode)
			return;
		this.mode = mode;
		storageSet(viewStorageKey, mode);
		for (const key in this.modeButtons)
			setAttr(this.modeButtons[key], 'aria-pressed', String(key === mode));
		this.refreshView();
	},

	setFlowDirection(direction) {
		this.flowDirection = direction;
		this.refreshView();
	},

	selectLeg(id) {
		this.selectedLeg = id;
		this.refreshView();
	},

	// The connection the schematic shows; empty for the busiest.
	selectFlow(id) {
		this.selectedFlow = id || '';
		this.refreshView();
	},

	refreshView() {
		if (this.ctx)
			this.updateView();
		else
			this.renderStatus();
	},

	historyFor(model) {
		const key = model.tag + '|' + model.startedAt;
		return this.histories[key] || (this.histories[key] = new History());
	},

	renderStatus() {
		const documents = normalizeDocuments(this.result);
		if (!documents.some((document) => document.node.tag === this.selectedTag))
			this.selectedTag = documents[0]?.node?.tag || null;
		const selected = documents.find((document) => document.node.tag === this.selectedTag),
		      generated = selected ? Date.parse(selected.generated_at) : 0,
		      stale = !!selected && (!generated || Date.now() - generated > 3000);

		setText(this.mpMeta, selected ? _('Updated %s · sing-box started %s').format(formatTime(selected.generated_at), formatTime(selected.process_started_at)) : _('Waiting for sing-box status data.'));
		const tags = documents.map((document) => document.node.tag);
		if (this.selectTags !== tags.join('\n')) {
			this.selectTags = tags.join('\n');
			this.mpSelect.replaceChildren(...tags.map((tag) => h('option', { value: tag }, displayTag(tag))));
		}
		if (this.selectedTag != null)
			this.mpSelect.value = this.selectedTag;
		this.mpSelector.hidden = !documents.length;

		const notices = [];
		if (this.error)
			notices.push(_('Failed to read Multipath status: %s').format(this.error));
		else if (stale)
			notices.push(_('Multipath status is out of date.'));
		// The OpenWrt feeds ship sing-box without Multipath; its version
		// names the fork when the right build is installed.
		// Builds before protocol v17 (alpha, beta, poc, nleg, v16) reject the
		// protocol or configuration this version uses.
		if (typeof this.features?.version === 'string' && !/multipath/.test(this.features.version))
			notices.push(_('The installed sing-box (%s) is a build without Multipath. Multipath nodes run on the singbox-multipath build of sing-box.').format(this.features.version || _('unknown version')));
		else if (typeof this.features?.version === 'string' && /multipath-(?:alpha|beta|poc|nleg|v1[0-6][a-z]?(?:\b|-))/i.test(this.features.version))
			notices.push(_('The installed sing-box (%s) speaks Multipath protocol v16 or older. This version of HomeProxy configures protocol v17: install the matching singbox-multipath build.').format(this.features.version));
		if (this.result?.incompatible_schemas?.length)
			notices.push(_('Status schema %s is unsupported. This page reads schema 6, from Multipath protocol v17: upgrade sing-box on both ends and restart HomeProxy.').format(this.result.incompatible_schemas.join(', ')));
		if (selected && number(selected.node.server_protocol) < 0)
			notices.push(_('The server refused this router\'s Multipath protocol version. Client and server need the same version, v17.'));
		const noticeKey = notices.join('\n');
		if (this.noticeKey !== noticeKey) {
			this.noticeKey = noticeKey;
			this.mpNotices.replaceChildren(...notices.map((text) => h('div', { 'class': 'mp-notice' }, text)));
		}

		this.mpState.hidden = !selected;
		if (selected) {
			const look = nodeLook(selected.node.logical?.state, stale);
			setAttr(this.mpState, 'class', 'mp-state mp-state-' + look[1]);
			setText(this.mpState, look[0]);
		}
		this.mpEmpty.hidden = !!selected;
		this.mpBody.hidden = !selected;
		toggleClass(this.root, 'mp-stale', stale);
		if (!selected) {
			this.ctx = null;
			return;
		}
		const model = buildModel(selected, stale), history = this.historyFor(model);
		history.push(model);
		if (!model.legs.some((leg) => leg.id === this.selectedLeg))
			this.selectedLeg = model.legs[0].id;
		this.ctx = { model: model, history: history, page: this };
		const legKey = model.tag + '|' + model.legs.map((leg) => leg.id + ':' + leg.tag + ':' + leg.uploadMode + ':' + leg.downloadMode).join(','),
		      mainKey = legKey + '|' + this.mode + '|' + model.server;
		const width = this.viewWidth();
		if (this.shapes.main !== mainKey || Math.abs(width - number(this.mainWidth)) >= 8) {
			this.shapes.main = mainKey;
			this.mainWidth = width;
			this.mpMain.replaceChildren();
			this.mainState = VIEWS[this.mode].build(this.mpMain, this.ctx, width);
		}
		if (this.shapes.lower !== legKey) {
			this.shapes.lower = legKey;
			this.mpLower.replaceChildren();
			const grid = h('div', { 'class': 'mp-lower' }), sections = h('div', { 'class': 'mp-sections' });
			this.lowerState = { chart: buildChart(grid, model), flows: buildFlows(grid, model) };
			this.mpLower.appendChild(grid);
			this.lowerState.detail = buildDetail(this.mpLower, model, this);
			this.mpLower.appendChild(sections);
			this.lowerState.sections = buildSections(sections, model, this);
		}
		this.updateView();
	},

	updateView() {
		const ctx = this.ctx;
		if (this.shapes.main && !this.shapes.main.endsWith('|' + this.mode + '|' + ctx.model.server)) {
			this.renderStatus();
			return;
		}
		VIEWS[this.mode].update(this.mainState, ctx);
		updateChart(this.lowerState.chart, ctx);
		updateFlows(this.lowerState.flows, ctx);
		updateDetail(this.lowerState.detail, ctx);
		updateSections(this.lowerState.sections, ctx);
	},

	animate() {
		if (this.animating || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function')
			return;
		this.animating = true;
		let last = 0;
		const loop = (now) => {
			const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
			last = now;
			const view = VIEWS[this.mode];
			if (!document.hidden && this.ctx && this.mainState && view.frame)
				view.frame(this.mainState, now, dt, this.ctx);
			window.requestAnimationFrame(loop);
		};
		window.requestAnimationFrame(loop);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
