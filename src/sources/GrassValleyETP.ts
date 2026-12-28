/**
 * Grass Valley K-Frame (ETP) Source Type for Tally Arbiter
 * --------------------------------------------------------
 * Protocol: GV Ethernet Tally Protocol (ETP), XML messages over TCP.
 *
 * EXPERIMENTAL: this worked against the K-Frame emulator, but was inconsistent on a real frame,
 * and has not been confirmed on one since.
 *
 * What this implementation does:
 *  - Connects to the K-Frame over TCP (default port 2012).
 *  - Sends an Authentication-Request (<ETP><Authentication-Request>...) subscribing to Suite=All.
 *  - Maintains a fixed 5s heartbeat (sends <Heartbeat/>, replies to <Heartbeat-Request/>).
 *  - Tokenizes the TCP stream into <ETP>...</ETP> frames (safe against TCP fragmentation).
 *  - Parses these messages using xml2js and reduces them into tally state:
 *      • EngineeringSourceMap  → builds the TA "addresses" list (engineering id + name).
 *      • LogicalSourceMap      → logical source id → name lookup.
 *      • VPEInputContribution  → for the selected ME, maps VPE input names
 *                                (BkgdA, Key1-fill, ...) to logical source ids.
 *      • VPEOutputContribution → for the selected ME, lists which VPE inputs feed each
 *                                output bus (PgmA, PvwA, ...). Combined with the two maps
 *                                above, this resolves the sources currently on the selected
 *                                Program/Preview buses and publishes tally.
 *      • Heartbeat-Request     → replies with <Heartbeat/>.
 *
 * Configuration (see GV_ETP_FIELDS): the operator picks the Suite, the ME to monitor, and
 * which output buses count as Program and Preview via dropdowns. Suite/ME are used to filter
 * the VPE messages down to the ones we care about.
 *
 * Note: heartbeat is fixed at 5000 ms (lift to config if a frame needs a different cadence).
 */

import findPackageJson from 'find-package-json'
import net from 'net'
import xml2js from 'xml2js'
import { logger } from '..'
import { RegisterTallyInput } from '../_decorators/RegisterTallyInput.decorator'
import { Source } from '../_models/Source'
import { TallyInput } from './_Source'
import { TallyInputConfigField } from '../_types/TallyInputConfigField'

// Read at runtime rather than imported: importing a file from outside src/ makes tsc nest the
// whole build under dist/src, where nothing that starts Tally Arbiter would find it.
const version = findPackageJson(__dirname).next()?.value?.version || 'unknown'

/** TA config fields shown in the UI for this source type. */
const GV_ETP_FIELDS: TallyInputConfigField[] = [
	{ fieldName: 'ip', fieldLabel: 'K-Frame IP Address', fieldType: 'text' },
	// 'number', not 'port': this is a remote port we connect to, not a local one we bind.
	{ fieldName: 'port', fieldLabel: 'TCP Port (default 2012)', fieldType: 'number', optional: true },
	{
		fieldName: 'suite',
		fieldLabel: 'Suite Number',
		fieldType: 'dropdown',
		help: 'We always subscribe to all suites on the frame; this setting filters the incoming data down to the suite you want to monitor.',
		options: [
			{ id: '1', label: '1' },
			{ id: '2', label: '2' },
			{ id: '3', label: '3' },
			{ id: '4', label: '4' },
		],
	},
	{
		fieldName: 'me',
		fieldLabel: 'ME to Monitor',
		fieldType: 'dropdown',
		// The id must match the VPE "Name" attribute the frame reports (e.g. PGM, ME1...).
		help: 'The mix/effects bank to follow. Must match how the frame names the VPE (PGM/PST is the main program/preset bank).',
		options: [
			{ id: 'PGM', label: 'PGM/PST' },
			{ id: 'ME1', label: 'ME 1' },
			{ id: 'ME2', label: 'ME 2' },
			{ id: 'ME3', label: 'ME 3' },
			{ id: 'ME4', label: 'ME 4' },
		],
	},
	{
		fieldName: 'pgm_bus',
		fieldLabel: 'Program Bus',
		fieldType: 'dropdown',
		options: [
			{ id: 'PgmA', label: 'Program A' },
			{ id: 'PgmB', label: 'Program B' },
			{ id: 'PgmC', label: 'Program C' },
			{ id: 'PgmD', label: 'Program D' },
		],
	},
	{
		fieldName: 'pvw_bus',
		fieldLabel: 'Preview Bus',
		fieldType: 'dropdown',
		options: [
			{ id: 'PvwA', label: 'Preview A' },
			{ id: 'PvwB', label: 'Preview B' },
			{ id: 'PvwC', label: 'Preview C' },
			{ id: 'PvwD', label: 'Preview D' },
		],
	},
]

@RegisterTallyInput(
	'f15e43b1',
	'Grass Valley K-Frame Ethernet Tally (EXPERIMENTAL)',
	'Uses the GV Ethernet Tally Protocol (ETP). Not yet confirmed on a real K-Frame, so check every camera and key before relying on it.',
	GV_ETP_FIELDS,
)
export class GrassValleyETP extends TallyInput {
	/** Raw TCP socket to the K-Frame */
	private client: net.Socket | undefined

	/** TCP port (defaults to 2012) */
	private port: number

	/** Rolling buffer that collects bytes until we find complete <ETP>...</ETP> frames */
	private rxBuf = ''

	/** Selected suite number */
	private suite: string

	/** Dropdown-selected "Program" and "Preview" Output numbers (string compare) */
	private me: string

	/** Selected Program and Preview bus */
	private pgm_bus: string
	private pvw_bus: string

	private logicalSourceMap: Map<string, string> = new Map() // id → name

	// Maps VPE input names (key1-fill, BkgdA, etc) → logical source ID
	private vpeInputContributions: Map<string, string> = new Map()

	// Cache of last received VPEOutputContribution for re-application on input changes
	private lastVpeOutputContribution: any = null

	private engineeringSourceMap: Map<string, string> = new Map() // name → ENG ID

	/** Fixed heartbeat timer handle (5000ms) */
	private heartbeatTimer?: NodeJS.Timeout

	constructor(source: Source) {
		super(source)

		this.connect()
	}

	/** Open/renew the TCP connection */
	private connect(): void {
		this.disconnect()

		// Read on every connect, because editing a source keeps this instance and reconnects it.
		const data = this.source.data
		this.port = Number(data.port) || 2012
		this.suite = data.suite || '1'
		this.me = data.me || 'PGM'
		this.pgm_bus = data.pgm_bus || 'PgmA'
		this.pvw_bus = data.pvw_bus || 'PvwA'

		// A new session starts with everything sent again, so nothing carries over from the last.
		this.rxBuf = ''
		this.logicalSourceMap.clear()
		this.engineeringSourceMap.clear()
		this.vpeInputContributions.clear()
		this.lastVpeOutputContribution = null

		const client = new net.Socket()
		this.client = client
		client.setEncoding('utf8') // keeps a character split across two packets intact

		client.on('connect', () => {
			this.connected.next(true)
			this.sendAuthenticationRequest() // "Hello", ask for Suite=All
			this.startHeartbeat() // fixed 5s heartbeat
		})

		client.on('data', (data) => {
			this.rxBuf += safeAscii(data.toString())
			this.consumeFrames() // try to extract and handle complete <ETP>...</ETP> messages
		})

		client.on('close', () => {
			if (this.client !== client) return // a socket we already replaced or closed
			this.disconnect()
			this.connected.next(false)
		})

		client.on('error', (err) => {
			logger(`Source: ${this.source.name}  ETP TCP error: ${err}`, 'error')
		})

		client.connect({ port: this.port, host: data.ip })
	}

	private disconnect(): void {
		this.stopHeartbeat()
		const client = this.client
		this.client = undefined
		client?.removeAllListeners('connect')
		client?.removeAllListeners('data')
		client?.destroy()
	}

	/** TA calls this when it wants us to try again */
	public reconnect(): void {
		this.connect()
	}

	/** Graceful shutdown from TA */
	public exit(): void {
		super.exit()
		clearTimeout(this.reconnectTimeout)
		this.disconnect()
		this.connected.next(false)
	}

	/* ====================================================================== */
	/*                              Protocol Core                             */
	/* ====================================================================== */

	/** Send the required Authentication-Request to begin an ETP session.
	 *  Suite is hardcoded to "All" per your preference (more data, simpler config).
	 */
	private sendAuthenticationRequest(): void {
		const xml =
			`<ETP><Authentication-Request>` +
			`<Protocol>GV Ethernet Tally</Protocol>` + // key string: server will respond with Authentication
			`<ProtocolVersion>3.0</ProtocolVersion>` + // K-Frame replies with <Version>3.0</Version>
			`<AppName>Tally Arbiter</AppName>` + // friendly name
			`<AppVersion>${version}</AppVersion>` + // TA version
			`<Suite>All</Suite>` + // important: subscribe to ALL suites
			`</Authentication-Request></ETP>`

		this.client?.write(xml)
	}

	/** Begin fixed 5s heartbeat (keepalive) and also be ready to reply to Heartbeat-Request */
	private startHeartbeat(): void {
		this.stopHeartbeat()
		this.heartbeatTimer = setInterval(() => {
			this.client?.write(`<ETP><Heartbeat/></ETP>`)
		}, 5000)
	}

	/** Halt heartbeats (on close/exit) */
	private stopHeartbeat(): void {
		if (this.heartbeatTimer) {
			clearInterval(this.heartbeatTimer)
			this.heartbeatTimer = undefined
		}
	}

	/* ====================================================================== */
	/*                            Framing / Tokenizer                         */
	/* ====================================================================== */

	/**
	 * Pull as many complete <ETP>...</ETP> frames as possible from rxBuf.
	 * Handles TCP fragmentation (partial frames) and concatenation (multiple frames back-to-back).
	 * If no full frame exists yet, we leave rxBuf as is until more data arrives.
	 */
	private consumeFrames(): void {
		while (true) {
			const start = this.rxBuf.indexOf('<ETP>')
			if (start < 0) {
				this.trimRxBuf()
				return
			}
			const end = this.rxBuf.indexOf('</ETP>', start)
			if (end < 0) {
				this.trimRxBuf()
				return
			}

			const frame = this.rxBuf.slice(start, end + '</ETP>'.length)

			this.rxBuf = this.rxBuf.slice(end + '</ETP>'.length)

			this.handleEtpFrame(frame)
		}
	}

	/** Keep the buffer from growing without bound if a device spews noise */
	private trimRxBuf(): void {
		if (this.rxBuf.length > 2_000_000) {
			this.rxBuf = this.rxBuf.slice(-200_000)
		}
	}

	/* ====================================================================== */
	/*                         ETP Frame Parsing / Dispatch                   */
	/* ====================================================================== */

	/**
	 * Parse one <ETP>...</ETP> frame and dispatch each known child element.
	 * Uses xml2js with explicitArray to normalize shapes and keep simple.
	 */
	private handleEtpFrame(xmlStr: string): void {
		xml2js.parseString(xmlStr, { explicitArray: true, trim: true }, (err, obj) => {
			if (err || !obj) {
				return
			}
			const etp = obj['ETP']
			if (!etp) return

			if (Object.prototype.hasOwnProperty.call(etp, 'Heartbeat-Request')) {
				this.client?.write(`<ETP><Heartbeat/></ETP>`)
			}

			// Names and inputs first, so that the outputs are resolved against current ones.
			for (const node of toArray(etp['LogicalSourceMap'])) this.applyLogicalSourceMap(node)
			for (const node of toArray(etp['EngineeringSourceMap'])) this.applyEngineeringSourceMap(node)
			for (const node of toArray(etp['VPEInputContribution'])) this.applyVpeInputContribution(node)
			for (const node of toArray(etp['VPEOutputContribution'])) this.applyVpeOutputContribution(node)
		})
	}

	/* ====================================================================== */
	/*                          Table Reducers / State                        */
	/* ====================================================================== */

	private applyLogicalSourceMap(node: any): void {
		const rows = toArray(node?.LogSrc)

		// Only apply if this is our suite
		const suite = node?.$?.Suite || '1'

		if (suite !== this.suite) {
			return
		}

		for (const r of rows) {
			const logicalId = r?.$?.ID?.toString()
			if (!logicalId) continue

			const name = (r?.Name?.[0] ?? '').toString()
			this.logicalSourceMap.set(logicalId, name || logicalId)
		}

		this.reapplyOutputs()
	}

	private applyEngineeringSourceMap(node: any): void {
		const rows = toArray(node?.EngSrc)

		this.engineeringSourceMap.clear()
		const addresses = new Map<string, string>()

		for (const r of rows) {
			const engId = r?.$?.ID?.toString()
			const name = r?.$?.Name?.toString() || engId

			if (!engId) continue

			this.engineeringSourceMap.set(name, engId)

			// UI: show only ENG-based addresses
			addresses.set(engId, `${engId} - ${name}`)
		}

		// Published as one list, because every change to it is broadcast in full.
		this.addresses.next(
			[...addresses]
				.map(([address, label]) => ({ address, label }))
				.sort((a, b) => a.address.localeCompare(b.address, undefined, { numeric: true })),
		)

		this.reapplyOutputs()
	}

	private applyVpeInputContribution(node: any): void {
		const suite = node?.$?.Suite || '1'

		if (suite !== this.suite) {
			return
		}

		// Sometimes the data comes in with ALL of the MEs, and sometimes just the one that
		// updated, so loop through node.VPE (an array) and only process the one matching our ME.
		const vpes = toArray(node.VPE)

		let myVpe: any = null

		for (const vpe of vpes) {
			const vpeName = vpe?.$?.Name || ''
			if (vpeName == this.me) {
				myVpe = vpe
				break
			}
		}

		if (!myVpe) {
			return
		}

		// Updated in place, not cleared first: if the frame sends only the inputs that changed,
		// clearing would forget the background and other keys, and drop their tally.
		for (const input of toArray(myVpe.Input)) {
			const sourceId = textOf(input)
			const inputName = input?.$?.Name || ''
			if (!inputName) continue

			if (sourceId) {
				this.vpeInputContributions.set(inputName, sourceId)
			} else {
				this.vpeInputContributions.delete(inputName)
			}
		}

		this.reapplyOutputs()
	}

	/** Work tally out again from the last outputs we were sent, after something they rely on changed */
	private reapplyOutputs(): void {
		if (this.lastVpeOutputContribution) {
			this.applyVpeOutputContribution(this.lastVpeOutputContribution)
		}
	}

	private applyVpeOutputContribution(node: any): void {
		const suite = node?.$?.Suite || '1'

		if (suite !== this.suite) {
			return
		}

		const vpes = toArray(node.VPE)

		let myVpe: any = null

		for (const vpe of vpes) {
			const vpeName = vpe?.$?.Name || ''
			if (vpeName == this.me) {
				myVpe = vpe
				break
			}
		}

		if (!myVpe) {
			return
		}

		this.lastVpeOutputContribution = node // Cache for later use by input handler

		const program = new Set<string>()
		const preview = new Set<string>()

		for (const out of toArray(myVpe.Output)) {
			const outName = out?.$?.Name || ''
			const inputNames = toArray(out?.Input).map(textOf)
			if (outName === this.pgm_bus) this.resolveSources(inputNames, program)
			if (outName === this.pvw_bus) this.resolveSources(inputNames, preview)
		}

		logger(
			`Source: ${this.source.name}  ETP program: ${[...program].join(', ') || 'none'}; preview: ${[...preview].join(', ') || 'none'}.`,
			'info-quiet',
		)

		// Taken as the full state of the ME, so anything not in it has gone off air.
		this.removeBusFromAllAddresses('program')
		this.removeBusFromAllAddresses('preview')
		for (const address of program) this.addBusToAddress(address, 'program')
		for (const address of preview) this.addBusToAddress(address, 'preview')
		this.sendTallyData()
	}

	/** Follow VPE inputs (BkgdA, Key1-fill...) to logical sources, then by name to engineering ids */
	private resolveSources(inputNames: string[], into: Set<string>): void {
		for (const inputName of inputNames) {
			const sourceId = this.vpeInputContributions.get(inputName)
			if (!sourceId) continue
			const engId = this.engineeringSourceMap.get(this.logicalSourceMap.get(sourceId))
			if (engId) into.add(engId)
		}
	}
}

/* ====================================================================== */
/*                                  Helpers                               */
/* ====================================================================== */

/** Normalize possibly-undefined value to an array */
function toArray<T = any>(x: any): T[] {
	if (!x) return []
	return Array.isArray(x) ? x : [x]
}

/**
 * Strip control characters that commonly break xml2js (everything below 0x20 except
 * tab/LF/CR, plus DEL) while preserving printable non-ASCII characters so accented or
 * non-Latin source names survive intact.
 */
function safeAscii(s: string): string {
	return s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
}

/** The text of an xml2js element, which is a plain string unless the element has attributes */
function textOf(node: any): string {
	return String((typeof node === 'string' ? node : node?._) ?? '').trim()
}
