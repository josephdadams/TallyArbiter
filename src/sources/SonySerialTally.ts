import net from 'net'
import { logger } from '..'
import { RegisterTallyInput } from '../_decorators/RegisterTallyInput.decorator'
import { Source } from '../_models/Source'
import { TallyInput } from './_Source'

// Sony XVS / MLS-X1 switchers, over the "Serial Tally" protocol. Despite the name this is
// TCP: Tally Arbiter connects to the switcher, which answers with a single ACK byte. From
// then on both directions carry frames of [count, ...count bytes].
//
// EXPERIMENTAL: this has not been run against a real switcher. The protocol details and the
// per-model source tables come from Bitfocus's Companion module, used under its license:
// https://github.com/bitfocus/companion-module-sony-serialtally
//
//   MIT License
//
//   Copyright (c) 2022 Bitfocus AS - Open Source
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all
//   copies or substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//   SOFTWARE.

const DEFAULT_PORT = 10010

const ACK = 0x84
// The longest frame we expect is a 256-bit tally at 39 bytes, so a count this large is a
// single-byte status code, or garbage, rather than the start of a frame.
const MIN_STATUS_BYTE = 0x80

const TALLY = 0x24
const SOURCE_NAME = 0x20

// How long to wait for the ACK before giving up on a connection and letting it retry.
const ACK_TIMEOUT = 10000
// Gap between outgoing commands, so that reading every name doesn't flood the switcher.
const SEND_INTERVAL = 10
// Names arrive one frame per source; the address list is published once they pause.
const NAME_SETTLE = 250

type TallySize = 128 | 256

// First pushed command code of each data size. From there, groups 1-8 take two codes each
// (red, then green), followed by one yellow code per group. A read uses the code minus 0x80.
const TALLY_BASE: Record<TallySize, number> = { 128: 0x91, 256: 0xd1 }

// [first source number, how many, label]. Where there is more than one, the label is numbered.
type SourceRange = [first: number, count: number, label: string]

const MODEL_SOURCES: Record<string, SourceRange[]> = {
	'xvs-9000': [
		[1, 160, 'Primary'],
		[165, 16, 'FC'],
		[181, 1, 'Black'],
		[182, 1, 'White'],
		[183, 1, 'Color Bkgd 1'],
		[184, 1, 'Color Bkgd 1-2'],
		[185, 1, 'Color Bkgd 2'],
		[186, 1, 'Color Bkgd 2-2'],
		[187, 20, 'FM'],
		[207, 4, 'CCR'],
		[211, 1, 'DME MON V'],
		[212, 1, 'DME MON K'],
		[215, 12, 'ME 1 Out'],
		[227, 1, 'ME 1 ProcV'],
		[228, 1, 'ME 1 ProcV-2'],
		[229, 1, 'ME 1 ProcK'],
		[230, 1, 'ME 1 ProcK-2'],
		[231, 12, 'ME 2 Out'],
		[243, 1, 'ME 2 ProcV'],
		[244, 1, 'ME 2 ProcV-2'],
		[245, 1, 'ME 2 ProcK'],
		[246, 1, 'ME 2 ProcK-2'],
		[247, 10, 'ME 3 Out'],
	],
	'xvs-g1': [
		[1, 48, 'Primary'],
		[181, 1, 'Black'],
		[182, 1, 'White'],
		[183, 1, 'Color Bkgd 1'],
		[185, 1, 'Color Bkgd 2'],
		[187, 16, 'FM'],
		[203, 4, 'CLIP'],
		[207, 1, 'DME MON3 V'],
		[208, 1, 'DME MON3 K'],
		[209, 1, 'DME MON4 V'],
		[210, 1, 'DME MON4 K'],
		[211, 1, 'DME MON1 V'],
		[212, 1, 'DME MON1 K'],
		[213, 1, 'DME MON2 V'],
		[214, 1, 'DME MON2 K'],
		[215, 8, 'ME 1 Out'],
		[231, 8, 'ME 2 Out'],
		[247, 8, 'ME 3 Out'],
	],
	'mls-x1': [
		[1, 160, 'Primary'],
		[217, 1, 'Black'],
		[218, 1, 'White'],
		[219, 2, 'Color Bkgd'],
		[221, 32, 'FM'],
		[253, 4, 'CLIP'],
	],
}

@RegisterTallyInput(
	'5d0be3c2',
	'Sony XVS / MLS-X1 Serial Tally (EXPERIMENTAL)',
	'Not yet tested against a real switcher. The switcher most likely needs the Serial Tally license from Sony. Red tally is reported as program and green as preview. The port is usually 10010. Tally Data Size must match the setting in the Serial Tally menu of the switcher.',
	[
		{ fieldName: 'ip', fieldLabel: 'IP Address', fieldType: 'text' },
		// 'number', not 'port': this is a remote port we connect to, not a local one we bind.
		{ fieldName: 'port', fieldLabel: 'Port (default 10010)', fieldType: 'number', optional: true },
		{
			fieldName: 'model',
			fieldLabel: 'Model',
			fieldType: 'dropdown',
			options: [
				{ id: 'xvs-9000', label: 'XVS-9000 / 8000 / 7000 / 6000' },
				{ id: 'xvs-g1', label: 'XVS-G1' },
				{ id: 'mls-x1', label: 'MLS-X1' },
			],
		},
		{
			fieldName: 'tallySize',
			fieldLabel: 'Tally Data Size',
			fieldType: 'dropdown',
			options: [
				{ id: '128', label: '128-bit (sources 1-128)' },
				{ id: '256', label: '256-bit (sources 1-256)' },
			],
		},
		{
			fieldName: 'tallyGroup',
			fieldLabel: 'Tally Group',
			fieldType: 'dropdown',
			options: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: String(n), label: `Group ${n}` })),
		},
	],
)
export class SonySerialTallySource extends TallyInput {
	private client: net.Socket | undefined
	private received = Buffer.alloc(0)
	private acknowledged = false
	private sizeWarningLogged = false
	private sendQueue: Buffer[] = []
	private sendTimer: NodeJS.Timeout | undefined
	private ackTimer: NodeJS.Timeout | undefined
	private nameTimer: NodeJS.Timeout | undefined
	private defaultLabels = new Map<number, string>()
	private names = new Map<number, string>()

	constructor(source: Source) {
		super(source)
		this.connect()
	}

	private get tallySize(): TallySize {
		return String(this.source.data.tallySize) === '256' ? 256 : 128
	}

	private get tallyGroup(): number {
		return Number(this.source.data.tallyGroup) || 1
	}

	private connect(): void {
		this.disconnect()
		this.loadSources()

		const client = new net.Socket()
		this.client = client
		client.setNoDelay(true)
		// The switcher only talks when something changes, so without this a dead
		// link would go unnoticed and tally would stay frozen instead of reconnecting.
		client.setKeepAlive(true, 10000)

		client.on('connect', () => {
			this.ackTimer = setTimeout(() => {
				logger(
					`Source: ${this.source.name}  Sony switcher accepted the connection but never acknowledged it. Check the port, and that Serial Tally is licensed and enabled on the switcher.`,
					'error',
				)
				client.destroy()
			}, ACK_TIMEOUT)
		})
		client.on('data', (data: Buffer) => this.handleData(data))
		client.on('error', (error) => {
			logger(`Source: ${this.source.name}  Sony Serial Tally connection error: ${error}`, 'error')
		})
		client.on('close', () => {
			if (this.client !== client) return // a socket we already replaced or closed
			this.disconnect()
			this.connected.next(false) // let the base class reconnect
		})

		client.connect(Number(this.source.data.port) || DEFAULT_PORT, this.source.data.ip)
	}

	// Done on every connect, not once, because editing a source keeps this same instance and
	// only reconnects it, possibly with a different model or data size.
	private loadSources(): void {
		this.sizeWarningLogged = false
		this.defaultLabels.clear()
		for (const [first, count, label] of MODEL_SOURCES[this.source.data.model] || MODEL_SOURCES['xvs-9000']) {
			for (let i = 0; i < count && first + i <= this.tallySize; i++) {
				this.defaultLabels.set(first + i, count > 1 ? `${label} ${i + 1}` : label)
			}
		}
		this.publishAddresses()
	}

	private disconnect(): void {
		clearTimeout(this.ackTimer)
		clearTimeout(this.nameTimer)
		clearInterval(this.sendTimer)
		this.sendTimer = undefined
		this.sendQueue = []
		this.received = Buffer.alloc(0)
		this.acknowledged = false

		// Cleared before destroying, so that the 'close' handler sees a socket it no longer owns.
		// The 'error' listener stays attached so a late error can't be raised as unhandled.
		const client = this.client
		this.client = undefined
		client?.removeAllListeners('connect')
		client?.removeAllListeners('data')
		client?.destroy()
	}

	private handleData(data: Buffer): void {
		this.received = Buffer.concat([this.received, data])

		while (this.received.length > 0) {
			const count = this.received[0]
			if (count >= MIN_STATUS_BYTE) {
				this.received = this.received.subarray(1)
				if (count === ACK && !this.acknowledged) this.handleAck()
				continue
			}
			if (this.received.length < count + 1) return // the rest of the frame is still to come

			const frame = this.received.subarray(0, count + 1)
			this.received = this.received.subarray(count + 1)
			this.handleFrame(frame)
		}
	}

	private handleAck(): void {
		this.acknowledged = true
		clearTimeout(this.ackTimer)
		this.connected.next(true)

		// Changes are pushed without being asked for, but what is already on air is not.
		const red = TALLY_BASE[this.tallySize] + (this.tallyGroup - 1) * 2
		for (const code of [red, red + 1]) {
			this.send([TALLY, code - 0x80, 0xff])
		}
		for (const number of this.defaultLabels.keys()) {
			this.send([SOURCE_NAME, 0x70, 0x50, number >> 8, number & 0xff])
		}
	}

	private send(body: number[]): void {
		this.sendQueue.push(Buffer.from([body.length, ...body]))
		if (this.sendTimer) return
		this.sendTimer = setInterval(() => {
			const command = this.sendQueue.shift()
			if (command) {
				this.client?.write(command)
			} else {
				clearInterval(this.sendTimer)
				this.sendTimer = undefined
			}
		}, SEND_INTERVAL)
	}

	private handleFrame(frame: Buffer): void {
		if (frame[1] === TALLY && frame[3] === 0xff) {
			this.handleTally(frame)
		} else if (frame[1] === SOURCE_NAME && frame[2] === 0xf0 && frame[3] === 0x50 && frame.length >= 6) {
			this.handleSourceName(frame)
		}
	}

	private handleTally(frame: Buffer): void {
		const size: TallySize = frame[2] >= TALLY_BASE[256] ? 256 : 128
		const offset = frame[2] - TALLY_BASE[size] - (this.tallyGroup - 1) * 2
		// 0 is red and 1 is green. Anything else is another group, or a yellow tally.
		if (offset !== 0 && offset !== 1) return
		const bus = offset === 0 ? 'program' : 'preview'

		if (size !== this.tallySize && !this.sizeWarningLogged) {
			this.sizeWarningLogged = true
			logger(
				`Source: ${this.source.name}  The switcher is sending ${size}-bit tally, but this source is set to ${this.tallySize}-bit. Change Tally Data Size to match, or tally already on air when Tally Arbiter connects may be missed.`,
				'error',
			)
		}

		const tallied = this.decodeTally(frame, size)
		if (!tallied) {
			logger(`Source: ${this.source.name}  Ignored a malformed tally message: ${frame.toString('hex')}`, 'error')
			return
		}

		// Every message lists all the sources tallied in this color, so it replaces the last one.
		this.removeBusFromAllAddresses(bus)
		for (const number of tallied) {
			this.addBusToAddress(String(number), bus)
		}
		this.sendTallyData()
	}

	/**
	 * The sources are split into blocks of eight, with a status bit for each block, highest
	 * block first. A set bit means a data byte follows for that block, whose own bits run from
	 * the lowest source up. Blocks with nothing tallied are left out of the data altogether.
	 */
	private decodeTally(frame: Buffer, size: TallySize): number[] | undefined {
		const statusStart = 4
		const blocks = size / 8
		let dataIndex = statusStart + blocks / 8
		if (frame.length < dataIndex) return undefined

		const tallied: number[] = []
		for (let i = 0; i < blocks; i++) {
			const status = frame[statusStart + (i >> 3)]
			if (!(status & (0x80 >> (i & 7)))) continue
			if (dataIndex >= frame.length) return undefined

			const data = frame[dataIndex++]
			const firstSource = (blocks - 1 - i) * 8 + 1
			for (let bit = 0; bit < 8; bit++) {
				if (data & (1 << bit)) tallied.push(firstSource + bit)
			}
		}
		return tallied
	}

	private handleSourceName(frame: Buffer): void {
		const number = frame.readUInt16BE(4)
		if (!this.defaultLabels.has(number)) return

		// A source without a name comes back either with no text at all or filled with 0xff.
		const text = frame.subarray(6)
		const name = text[0] === 0xff ? '' : text.toString('latin1').replace(/\0/g, '').trim()
		if (name === (this.names.get(number) || '')) return

		this.names.set(number, name)
		clearTimeout(this.nameTimer)
		this.nameTimer = setTimeout(() => this.publishAddresses(), NAME_SETTLE)
	}

	// Published as one list, because addAddress() broadcasts the whole list on every call.
	private publishAddresses(): void {
		this.addresses.next(
			[...this.defaultLabels].map(([number, defaultLabel]) => {
				const name = this.names.get(number)
				return { label: name ? `${name} (${defaultLabel})` : defaultLabel, address: String(number) }
			}),
		)
	}

	public reconnect(): void {
		this.connect()
	}

	public exit(): void {
		super.exit()
		clearTimeout(this.reconnectTimeout)
		this.disconnect()
		this.connected.next(false)
	}
}
