/* Tally Arbiter Relay Listener -- web interface */

// Serves a small status and configuration page from the listener itself, so a headless Pi can be
// checked and configured from a browser instead of an SSH session. Uses only node:http, to keep
// the dependency footprint on a Pi Zero where it is.
//
// The caller passes in accessors rather than this module reaching into the listener's state, so
// everything the page shows is the live state of the running process -- including tally activity.

const http = require('node:http')

const DEFAULT_WEB_PORT = 5555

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
  .grouprow td:first-child { font-weight: 600; }
</style>
</head>
<body>
<header>
  <h1>Relay Listener</h1>
  <span class="pill"><span class="dot" id="connDot"></span><span id="connText">connecting…</span></span>
  <span class="pill muted" id="serverText">—</span>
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
      Saving the configuration rewrites <span class="mono">config_relays.json</span>. Server changes
      take effect when the listener restarts.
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

function deviceOptionsHtml(selected) {
  var html = '<option value="">(unassigned)</option>'
  var found = false
  if (state.devices && state.devices.length) {
    for (var i = 0; i < state.devices.length; i++) {
      var d = state.devices[i]
      if (d.id === selected) found = true
      html += '<option value="' + esc(d.id) + '"' + (d.id === selected ? ' selected' : '') + '>'
        + esc(d.name) + '</option>'
    }
  }
  // keep an id the server did not list, so opening the page offline cannot silently drop it
  if (selected && !found) {
    html += '<option value="' + esc(selected) + '" selected>' + esc(selected) + ' (not on server)</option>'
  }
  return html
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

  if (!groups.length) {
    host.innerHTML = '<p class="empty">No relay groups configured yet. Add one to map a relay to a '
      + 'Tally Arbiter device.</p>'
    return
  }

  var html = '<table><thead><tr><th>Group</th><th>Device</th><th>Relays</th><th></th></tr></thead><tbody>'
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

function renderServer() {
  if (draft) return // do not fight the user's typing
  var s = (state.config && state.config.server_config) || {}
  el('srvIp').value = s.ip || ''
  el('srvPort').value = s.port || ''
  el('srvMdns').checked = !!s.useMDNS
}

function renderStatus() {
  var connected = state.server && state.server.connected
  el('connDot').className = 'dot ' + (connected ? 'up' : 'down')
  el('connText').textContent = connected ? 'connected' : 'not connected'
  var s = (state.config && state.config.server_config) || {}
  el('serverText').textContent = (s.ip || '?') + ':' + (s.port || '?') + (s.useMDNS ? ' (mDNS)' : '')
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

document.addEventListener('change', function (ev) {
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
})

;['srvIp', 'srvPort', 'srvMdns'].forEach(function (id) {
  el(id).addEventListener('change', function () {
    var cfg = ensureDraft()
    cfg.server_config.ip = el('srvIp').value.trim()
    cfg.server_config.port = Number(el('srvPort').value)
    cfg.server_config.useMDNS = el('srvMdns').checked
  })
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
