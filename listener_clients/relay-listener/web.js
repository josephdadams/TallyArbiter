/* Tally Arbiter Relay Listener -- web interface */

// Serves a small status and configuration page from the listener itself, so a headless Pi can be
// checked and configured from a browser instead of an SSH session. Uses only node:http, to keep
// the dependency footprint on a Pi Zero where it is.
//
// The caller passes in accessors rather than this module reaching into the listener's state, so
// everything the page shows is the live state of the running process -- including tally activity.

const http = require('node:http')

const DEFAULT_WEB_PORT = 5555

// The Tally Arbiter wordmark, inlined as a data URI. The listener serves one file and has no
// static assets of its own; fetching it from the Tally Arbiter server instead would make the
// page depend on a server that may be exactly what is unreachable when someone opens it.
const LOGO_DATA_URI =
	'data:image/png;base64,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'

function sendJson(res, status, body) {
	const payload = JSON.stringify(body)
	res.writeHead(status, {
		'Content-Type': 'application/json',
		'Content-Length': Buffer.byteLength(payload),
		'Cache-Control': 'no-store',
	})
	res.end(payload)
}

//reads a JSON request body, with a cap so a bad client cannot exhaust memory on a small Pi
function readJsonBody(req, limitBytes = 256 * 1024) {
	return new Promise((resolve, reject) => {
		let size = 0
		const chunks = []

		req.on('data', (chunk) => {
			size += chunk.length
			if (size > limitBytes) {
				reject(new Error('Request body too large'))
				req.destroy()
				return
			}
			chunks.push(chunk)
		})
		req.on('end', () => {
			if (chunks.length === 0) return resolve({})
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
			} catch (error) {
				reject(new Error(`Body is not valid JSON: ${error.message}`))
			}
		})
		req.on('error', reject)
	})
}

//rejects anything that would not round-trip through index.js's own config handling
function validateConfig(config) {
	if (!config || typeof config !== 'object') return 'Configuration must be an object.'
	if (!config.server_config || typeof config.server_config !== 'object') return 'server_config is missing.'

	const { ip, port } = config.server_config
	if (ip !== undefined && typeof ip !== 'string') return 'server_config.ip must be a string.'
	if (port !== undefined && !(Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) < 65536)) {
		return 'server_config.port must be a port number.'
	}

	if (!Array.isArray(config.relay_groups)) return 'relay_groups must be an array.'

	for (const group of config.relay_groups) {
		if (!group || typeof group !== 'object') return 'Each relay group must be an object.'
		if (group.id === undefined || group.id === null || String(group.id) === '') return 'Each relay group needs an id.'
		if (!Array.isArray(group.relays)) return `Relay group ${group.id} needs a relays array.`

		for (const relay of group.relays) {
			if (!relay || typeof relay !== 'object') return `Relay group ${group.id} has a malformed relay.`
			if (typeof relay.relaySerial !== 'string' || relay.relaySerial === '') {
				return `Relay group ${group.id} has a relay with no relaySerial.`
			}
			const n = Number(relay.relayNumber)
			if (!Number.isInteger(n) || n < 1 || n > 8) {
				return `Relay group ${group.id} has relayNumber ${relay.relayNumber}; it must be 1-8.`
			}
			if (typeof relay.busType !== 'string' || relay.busType === '') {
				return `Relay group ${group.id} has a relay with no busType.`
			}
		}
	}
	return null
}

function startWebServer(deps) {
	const {
		port = DEFAULT_WEB_PORT,
		host = '0.0.0.0',
		getState,
		pulseRelay,
		setRelay,
		applyConfig,
		logger = () => {},
	} = deps

	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
		const route = url.pathname

		try {
			if (req.method === 'GET' && (route === '/' || route === '/index.html')) {
				const html = renderPage()
				res.writeHead(200, {
					'Content-Type': 'text/html; charset=utf-8',
					'Content-Length': Buffer.byteLength(html),
					'Cache-Control': 'no-store',
				})
				return res.end(html)
			}

			if (req.method === 'GET' && route === '/api/state') {
				return sendJson(res, 200, getState())
			}

			if (req.method === 'POST' && route === '/api/pulse') {
				const body = await readJsonBody(req)
				const result = await pulseRelay(body.serial, Number(body.relay))
				return sendJson(res, result.ok ? 200 : 400, result)
			}

			if (req.method === 'POST' && route === '/api/relay') {
				const body = await readJsonBody(req)
				const result = setRelay(body.serial, Number(body.relay), Boolean(body.state))
				return sendJson(res, result.ok ? 200 : 400, result)
			}

			if (req.method === 'POST' && route === '/api/config') {
				const body = await readJsonBody(req)
				const problem = validateConfig(body)
				if (problem) return sendJson(res, 400, { ok: false, error: problem })

				const result = applyConfig(body)
				return sendJson(res, result.ok ? 200 : 400, result)
			}

			return sendJson(res, 404, { ok: false, error: 'Not found' })
		} catch (error) {
			return sendJson(res, 400, { ok: false, error: error.message })
		}
	})

	server.on('error', (error) => {
		if (error.code === 'EADDRINUSE') {
			logger(`Web interface could not start: port ${port} is already in use.`, 'error')
		} else {
			logger(`Web interface error: ${error.message}`, 'error')
		}
	})

	server.listen(port, host, () => {
		logger(`Web interface running on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`, 'info')
	})

	return server
}

module.exports = { startWebServer, validateConfig, DEFAULT_WEB_PORT }

//The page is static: everything it shows comes from /api/state, so there is nothing to interpolate
//here. The client script uses string concatenation rather than template literals so this file needs
//no escaping gymnastics.
function renderPage() {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tally Arbiter Relay Listener</title>
<style>
  :root {
    --bg: #15171c; --panel: #1e2128; --panel2: #262a33; --line: #343945;
    --text: #e8eaee; --dim: #9aa1ad; --accent: #4a9eff;
    --on: #e13535; --preview: #3fe481; --off: #3a3f4b; --warn: #f0b429;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
    padding: 14px 20px; background: var(--panel); border-bottom: 1px solid var(--line); }
  h1 { font-size: 17px; margin: 0; font-weight: 650; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em;
    color: var(--dim); margin: 0 0 12px; font-weight: 600; }
  main { padding: 20px; max-width: 1100px; margin: 0 auto; display: grid; gap: 20px; }
  section { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 18px; }
  .pill { display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px;
    border-radius: 999px; font-size: 13px; font-weight: 600; background: var(--panel2); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--off); }
  .dot.up { background: var(--preview); } .dot.down { background: var(--on); }
  .muted { color: var(--dim); } .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .logo { height: 24px; width: auto; display: block; flex: none; }
  a.pill { text-decoration: none; border: 1px solid transparent;
    transition: color .12s, border-color .12s; }
  a.pill[href]:hover { color: var(--accent); border-color: var(--accent); }
  a.pill:not([href]) { cursor: default; }
  .board { margin-bottom: 20px; } .board:last-child { margin-bottom: 0; }
  .board-name { font-weight: 650; margin-bottom: 3px; }
  .board-meta { font-size: 12.5px; color: var(--dim); margin-bottom: 10px; }
  .relays { display: flex; flex-wrap: wrap; gap: 10px; }
  .relay { background: var(--panel2); border: 1px solid var(--line); border-radius: 8px;
    padding: 10px 12px; min-width: 124px; cursor: pointer; text-align: left;
    color: var(--text); font: inherit; transition: border-color .12s, background .12s; }
  .relay:hover { border-color: var(--accent); }
  .relay:disabled { opacity: .55; cursor: not-allowed; }
  .relay .num { font-size: 12px; color: var(--dim); display: flex;
    justify-content: space-between; align-items: center; gap: 8px; }
  .relay .state { display: block; font-weight: 700; font-size: 15px; margin-top: 3px; }
  .relay.on { border-color: var(--on); background: #3a1f23; }
  .relay.on .state { color: var(--on); }
  .relay.unknown .state { color: var(--warn); }
  .relay .map { display: block; font-size: 11.5px; color: var(--dim); margin-top: 4px;
    max-width: 150px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .05em;
    color: var(--dim); font-weight: 600; padding: 0 10px 8px 0; }
  td { padding: 8px 10px 8px 0; border-top: 1px solid var(--line); vertical-align: top; }
  input, select { background: var(--panel2); color: var(--text); border: 1px solid var(--line);
    border-radius: 6px; padding: 7px 9px; font: inherit; font-size: 14px; }
  input:focus, select:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  button.action { background: var(--accent); color: #06111f; border: 0; border-radius: 7px;
    padding: 8px 15px; font: inherit; font-weight: 650; cursor: pointer; }
  button.action.ghost { background: var(--panel2); color: var(--text); border: 1px solid var(--line); }
  button.action.danger { background: var(--panel2); color: var(--on); border: 1px solid var(--line); }
  button.action:disabled { opacity: .5; cursor: not-allowed; }
  .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .spread { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
  .toast { position: fixed; left: 50%; transform: translateX(-50%); bottom: 22px;
    background: var(--panel2); border: 1px solid var(--line); border-radius: 8px;
    padding: 10px 16px; font-size: 14px; opacity: 0; pointer-events: none; transition: opacity .2s; }
  .toast.show { opacity: 1; } .toast.bad { border-color: var(--on); color: #ff9c9c; }
  .empty { color: var(--dim); font-size: 14px; }
  .notice { font-size: 13.5px; color: var(--text); background: var(--panel2);
    border: 1px solid var(--line); border-left: 3px solid var(--warn);
    border-radius: 6px; padding: 10px 12px; margin: 0 0 14px; }
  .grouprow td:first-child { font-weight: 600; }
</style>
</head>
<body>
<header>
  <img class="logo" src="${LOGO_DATA_URI}" alt="Tally Arbiter">
  <h1>Relay Listener</h1>
  <span class="pill"><span class="dot" id="connDot"></span><span id="connText">connecting…</span></span>
  <a class="pill muted" id="serverText" target="_blank" rel="noopener noreferrer">—</a>
  <span class="pill muted" id="pollText">—</span>
</header>

<main>
  <section>
    <div class="spread">
      <h2 style="margin:0">Relays</h2>
      <div class="row">
        <button class="action ghost" id="allOffBtn">All off</button>
      </div>
    </div>
    <div id="boards"><p class="empty">Looking for relay boards…</p></div>
    <p class="muted" style="font-size:12.5px;margin:14px 0 0">
      Click a relay to pulse it for 1.5 seconds. States are read back from the board itself, so what
      you see here is the hardware's own report, not what the listener believes it set.
    </p>
  </section>

  <section>
    <div class="spread">
      <h2 style="margin:0">Relay groups</h2>
      <div class="row">
        <button class="action ghost" id="addGroupBtn">Add group</button>
        <button class="action" id="saveBtn" disabled>Save configuration</button>
      </div>
    </div>
    <div id="groups"></div>
  </section>

  <section>
    <h2>Tally Arbiter server</h2>
    <div class="row">
      <label class="muted" for="srvIp">Address</label>
      <input id="srvIp" size="18" placeholder="192.168.1.10">
      <label class="muted" for="srvPort">Port</label>
      <input id="srvPort" size="6" placeholder="4455">
      <label class="muted"><input type="checkbox" id="srvMdns"> discover with mDNS</label>
    </div>
    <p class="muted" style="font-size:12.5px;margin:12px 0 0">
      Saving the configuration rewrites <span class="mono">config_relays.json</span> and reconnects
      to the address above. There is nothing to restart.
    </p>
  </section>
</main>

<div class="toast" id="toast"></div>

<script>
var state = null
var draft = null        // null until the user edits something
var busy = false

function el(id) { return document.getElementById(id) }

function toast(message, bad) {
  var t = el('toast')
  t.textContent = message
  t.className = 'toast show' + (bad ? ' bad' : '')
  clearTimeout(t._timer)
  t._timer = setTimeout(function () { t.className = 'toast' }, 2600)
}

function api(path, body) {
  return fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, data: j } }) })
}

// what a relay is mapped to, for the label under each chip
function mappingFor(cfg, serial, number) {
  var groups = (cfg && cfg.relay_groups) || []
  for (var i = 0; i < groups.length; i++) {
    var relays = groups[i].relays || []
    for (var j = 0; j < relays.length; j++) {
      if (relays[j].relaySerial === serial && Number(relays[j].relayNumber) === number) {
        return { deviceId: groups[i].deviceId, busType: relays[j].busType }
      }
    }
  }
  return null
}

function deviceName(deviceId) {
  if (!state || !state.devices) return deviceId || 'unassigned'
  for (var i = 0; i < state.devices.length; i++) {
    if (state.devices[i].id === deviceId) return state.devices[i].name
  }
  return deviceId || 'unassigned'
}

// The grid is rebuilt only when the set of boards changes. Everything else is updated in place,
// because replacing innerHTML on every poll would throw away a click that lands mid-render.
var boardsSignature = ''
var relayNodes = {}

function signatureOf(boards) {
  var parts = []
  for (var i = 0; i < boards.length; i++) {
    parts.push(boards[i].serial + '/' + boards[i].relayCount + '/' + (boards[i].simulated ? 's' : 'h'))
  }
  return parts.join('|')
}

function buildBoards() {
  var html = ''
  for (var b = 0; b < state.boards.length; b++) {
    var board = state.boards[b]
    html += '<div class="board">'
    html += '<div class="board-name">' + esc(board.product || 'USB relay') + ' '
    html += '<span class="mono muted">' + esc(board.serial || '(no serial)') + '</span></div>'
    html += '<div class="board-meta">' + board.relayCount + ' channels &middot; '
    html += '<span class="mono">' + esc(board.path || '') + '</span></div>'
    html += '<div class="relays">'

    for (var n = 1; n <= board.relayCount; n++) {
      html += '<button class="relay" data-serial="' + esc(board.serial) + '" data-relay="' + n + '"'
      html += (board.simulated ? ' disabled' : '') + '>'
      html += '<span class="num">relay ' + n + '</span>'
      html += '<span class="state"></span><span class="map"></span>'
      html += '</button>'
    }
    html += '</div></div>'
  }
  el('boards').innerHTML = html

  // key the buttons directly rather than re-querying with an attribute selector, which would
  // need escaping for odd serials
  relayNodes = {}
  var nodes = document.querySelectorAll('.relay')
  for (var i = 0; i < nodes.length; i++) {
    relayNodes[nodes[i].dataset.serial + ':' + nodes[i].dataset.relay] = nodes[i]
  }
}

function renderBoards() {
  if (!state.boards || state.boards.length === 0) {
    boardsSignature = ''
    el('boards').innerHTML = '<p class="empty">No relay boards detected. If they are plugged in, '
      + 'this is usually permissions &mdash; see the udev rule in the README.</p>'
    return
  }

  var signature = signatureOf(state.boards)
  if (signature !== boardsSignature) {
    boardsSignature = signature
    buildBoards()
  }

  var cfg = draft || state.config
  for (var b = 0; b < state.boards.length; b++) {
    var board = state.boards[b]
    for (var n = 1; n <= board.relayCount; n++) {
      var btn = relayNodes[board.serial + ':' + n]
      if (!btn) continue

      var st = board.states[n - 1]
      var cls = 'relay' + (st === true ? ' on' : '') + (st === null ? ' unknown' : '')
      if (btn.className !== cls) btn.className = cls

      var stateText = st === true ? 'ON' : st === false ? 'off' : 'unknown'
      var stateEl = btn.querySelector('.state')
      if (stateEl.textContent !== stateText) stateEl.textContent = stateText

      var map = mappingFor(cfg, board.serial, n)
      var mapText = map ? deviceName(map.deviceId) + ' · ' + map.busType : 'not mapped'
      var mapEl = btn.querySelector('.map')
      if (mapEl.textContent !== mapText) mapEl.textContent = mapText
    }
  }
}

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function busOptionsHtml(selected) {
  var types = []
  if (state.busOptions && state.busOptions.length) {
    for (var i = 0; i < state.busOptions.length; i++) {
      var t = state.busOptions[i].type
      if (t && types.indexOf(t) === -1) types.push(t)
    }
  }
  if (!types.length) types = ['program', 'preview']

  var html = ''
  for (var k = 0; k < types.length; k++) {
    html += '<option value="' + esc(types[k]) + '"' + (types[k] === selected ? ' selected' : '') + '>'
      + esc(types[k]) + '</option>'
  }
  return html
}

function haveDeviceList() {
  return !!(state.devices && state.devices.length)
}

function deviceOptionsHtml(selected) {
  // when a Device is deleted the server reassigns its listener clients to the literal id
  // 'unassigned', which is a sentinel rather than an id to look up or print as one
  if (selected === 'unassigned') selected = ''

  var html = '<option value="">(unassigned)</option>'
  var found = false
  if (haveDeviceList()) {
    for (var i = 0; i < state.devices.length; i++) {
      var d = state.devices[i]
      if (d.id === selected) found = true
      html += '<option value="' + esc(d.id) + '"' + (d.id === selected ? ' selected' : '') + '>'
        + esc(d.name) + '</option>'
    }
  }
  // keep an id the server did not list, so opening the page offline cannot silently drop it.
  // With no list at all, 'not on server' would be a guess: say which it is instead, and let
  // the notice above the table explain why.
  if (selected && !found) {
    var note = haveDeviceList() ? ' (not on server)' : ' (no device list)'
    html += '<option value="' + esc(selected) + '" selected>' + esc(selected) + note + '</option>'
  }
  return html
}

// An empty device list and a device that was deleted look identical in the rows themselves, and
// the usual cause -- a server whose configuration was replaced, so its devices were added after
// this listener connected -- is not something an id on its own can tell anyone.
function deviceNoticeHtml() {
  if (haveDeviceList()) return ''

  if (!(state.server && state.server.connected)) {
    return '<p class="notice">Not connected to the Tally Arbiter server, so there are no device '
      + 'names to show. The ids below are the ones this listener has stored; nothing has been lost.</p>'
  }

  return '<p class="notice">Connected, but the Tally Arbiter server reports no devices at all. '
    + 'Add them there and they will appear here within a few seconds. The ids below are the ones '
    + 'this listener has stored; nothing has been lost.</p>'
}

function boardOptionsHtml(selected) {
  var html = ''
  var serials = []
  for (var i = 0; i < (state.boards || []).length; i++) {
    if (state.boards[i].serial) serials.push(state.boards[i].serial)
  }
  if (selected && serials.indexOf(selected) === -1) serials.push(selected)
  if (!serials.length) return '<option value="">(no boards)</option>'

  for (var k = 0; k < serials.length; k++) {
    html += '<option value="' + esc(serials[k]) + '"' + (serials[k] === selected ? ' selected' : '') + '>'
      + esc(serials[k]) + '</option>'
  }
  return html
}

function renderGroups() {
  var cfg = draft || state.config
  var groups = (cfg && cfg.relay_groups) || []
  var host = el('groups')

  // a poll must not rebuild the table while the user is inside it: an open dropdown would be
  // torn out mid-choice. Edits re-render through the draft path below, which is never skipped.
  if (!draft && host.contains(document.activeElement)) return

  if (!groups.length) {
    host.innerHTML = deviceNoticeHtml() + '<p class="empty">No relay groups configured yet. Add one '
      + 'to map a relay to a Tally Arbiter device.</p>'
    return
  }

  var html = deviceNoticeHtml()
  html += '<table><thead><tr><th>Group</th><th>Device</th><th>Relays</th><th></th></tr></thead><tbody>'
  for (var g = 0; g < groups.length; g++) {
    var group = groups[g]
    html += '<tr class="grouprow"><td>' + esc(group.id) + '</td>'
    html += '<td><select data-group="' + g + '" data-field="deviceId">'
      + deviceOptionsHtml(group.deviceId) + '</select></td>'
    html += '<td>'

    var relays = group.relays || []
    for (var r = 0; r < relays.length; r++) {
      html += '<div class="row" style="margin-bottom:6px">'
      html += '<select data-group="' + g + '" data-relay="' + r + '" data-field="relaySerial">'
        + boardOptionsHtml(relays[r].relaySerial) + '</select>'
      html += '<input type="number" min="1" max="8" size="2" style="width:62px" value="'
        + esc(relays[r].relayNumber) + '" data-group="' + g + '" data-relay="' + r
        + '" data-field="relayNumber">'
      html += '<select data-group="' + g + '" data-relay="' + r + '" data-field="busType">'
        + busOptionsHtml(relays[r].busType) + '</select>'
      html += '<button class="action danger" data-remove-relay="' + r + '" data-group="' + g
        + '">Remove</button>'
      html += '</div>'
    }
    html += '<button class="action ghost" data-add-relay="' + g + '">Add relay</button>'
    html += '</td>'
    html += '<td><button class="action danger" data-remove-group="' + g + '">Delete</button></td></tr>'
  }
  html += '</tbody></table>'
  host.innerHTML = html
}

// the first edit forks a draft, so live polling stops overwriting what is being typed
function ensureDraft() {
  if (!draft) draft = JSON.parse(JSON.stringify(state.config))
  el('saveBtn').disabled = false
  return draft
}

// writing to a field the user is in moves the caret, even when the value has not changed
function setUnlessFocused(node, value) {
  if (node === document.activeElement) return
  if (node.value !== value) node.value = value
}

function renderServer() {
  if (draft) return // do not fight the user's typing
  var s = (state.config && state.config.server_config) || {}
  setUnlessFocused(el('srvIp'), s.ip || '')
  setUnlessFocused(el('srvPort'), s.port === undefined || s.port === null ? '' : String(s.port))
  if (el('srvMdns') !== document.activeElement) el('srvMdns').checked = !!s.useMDNS
}

function renderStatus() {
  var connected = state.server && state.server.connected
  el('connDot').className = 'dot ' + (connected ? 'up' : 'down')
  el('connText').textContent = connected ? 'connected' : 'not connected'
  var s = (state.config && state.config.server_config) || {}
  var serverEl = el('serverText')
  var label = (s.ip || '?') + ':' + (s.port || '?') + (s.useMDNS ? ' (mDNS)' : '')
  if (serverEl.textContent !== label) serverEl.textContent = label

  // the pill opens the Tally Arbiter server's own web interface. A bare IPv6 literal needs
  // brackets in a URL; a hostname or IPv4 address does not.
  var host = s.ip ? (s.ip.indexOf(':') !== -1 ? '[' + s.ip + ']' : s.ip) : ''
  var href = host ? 'http://' + host + (s.port ? ':' + s.port : '') + '/' : ''
  if (serverEl.getAttribute('href') !== href) {
    if (href) {
      serverEl.setAttribute('href', href)
      serverEl.title = 'Open ' + href + ' in a new tab'
    } else {
      serverEl.removeAttribute('href')
      serverEl.removeAttribute('title')
    }
  }
  el('pollText').textContent = state.boards ? state.boards.length + ' board(s)' : '—'
}

function render() {
  if (!state) return
  renderStatus()
  renderBoards()
  if (!draft) renderGroups()   // same reason as renderServer
  renderServer()
}

function poll() {
  api('/api/state').then(function (r) {
    if (!r.ok) return
    state = r.data
    render()
  }).catch(function () { /* a dropped poll is not worth a toast; the next one will tell us */ })
}

document.addEventListener('click', function (ev) {
  var relayBtn = ev.target.closest ? ev.target.closest('.relay') : null
  if (relayBtn && !relayBtn.disabled) {
    if (busy) return
    busy = true
    api('/api/pulse', { serial: relayBtn.dataset.serial, relay: Number(relayBtn.dataset.relay) })
      .then(function (r) {
        busy = false
        if (!r.ok) return toast(r.data.error || 'Pulse failed', true)
        toast(r.data.confirmed
          ? 'Relay ' + relayBtn.dataset.relay + ' confirmed switching'
          : 'Relay ' + relayBtn.dataset.relay + ' did NOT confirm', !r.data.confirmed)
      }).catch(function (e) { busy = false; toast(String(e), true) })
    return
  }

  var t = ev.target
  if (t.dataset && t.dataset.removeGroup !== undefined) {
    ensureDraft().relay_groups.splice(Number(t.dataset.removeGroup), 1)
    return renderGroups()
  }
  if (t.dataset && t.dataset.addRelay !== undefined) {
    var g = ensureDraft().relay_groups[Number(t.dataset.addRelay)]
    var firstBoard = (state.boards && state.boards[0] && state.boards[0].serial) || ''
    g.relays.push({ relaySerial: firstBoard, relayNumber: 1, busType: 'program' })
    return renderGroups()
  }
  if (t.dataset && t.dataset.removeRelay !== undefined) {
    ensureDraft().relay_groups[Number(t.dataset.group)].relays.splice(Number(t.dataset.removeRelay), 1)
    return renderGroups()
  }
})

el('addGroupBtn').addEventListener('click', function () {
  var d = ensureDraft()
  var nextId = String(d.relay_groups.length + 1)
  var taken = d.relay_groups.some(function (x) { return String(x.id) === nextId })
  if (taken) nextId = String(Date.now())
  d.relay_groups.push({ id: nextId, relays: [], deviceId: '' })
  renderGroups()
})

el('allOffBtn').addEventListener('click', function () {
  var boards = state.boards || []
  var calls = []
  for (var b = 0; b < boards.length; b++) {
    if (boards[b].simulated) continue
    for (var n = 1; n <= boards[b].relayCount; n++) {
      calls.push(api('/api/relay', { serial: boards[b].serial, relay: n, state: false }))
    }
  }
  Promise.all(calls).then(function () { toast('All relays switched off'); poll() })
})

// 'input' fires on every keystroke, 'change' only when a field loses focus. Both are wired up:
// forking the draft on the first keystroke is what stops the poll from rewriting the field
// mid-word, and 'change' still catches a select or a checkbox.
function onGroupEdit(ev) {
  var d = ev.target.dataset || {}
  if (d.group === undefined) return
  var cfg = ensureDraft()
  var group = cfg.relay_groups[Number(d.group)]

  if (d.relay !== undefined) {
    var relay = group.relays[Number(d.relay)]
    relay[d.field] = d.field === 'relayNumber' ? Number(ev.target.value) : ev.target.value
  } else {
    group[d.field] = ev.target.value
  }
}

document.addEventListener('input', onGroupEdit)
document.addEventListener('change', onGroupEdit)

function onServerEdit() {
  var cfg = ensureDraft()
  cfg.server_config.ip = el('srvIp').value.trim()
  cfg.server_config.port = Number(el('srvPort').value)
  cfg.server_config.useMDNS = el('srvMdns').checked
}

;['srvIp', 'srvPort', 'srvMdns'].forEach(function (id) {
  el(id).addEventListener('input', onServerEdit)
  el(id).addEventListener('change', onServerEdit)
})

el('saveBtn').addEventListener('click', function () {
  if (!draft) return
  el('saveBtn').disabled = true
  api('/api/config', draft).then(function (r) {
    if (!r.ok) {
      el('saveBtn').disabled = false
      return toast(r.data.error || 'Save failed', true)
    }
    draft = null
    toast('Configuration saved')
    poll()
  }).catch(function (e) { el('saveBtn').disabled = false; toast(String(e), true) })
})

poll()
setInterval(poll, 700)
</script>
</body>
</html>`
}
