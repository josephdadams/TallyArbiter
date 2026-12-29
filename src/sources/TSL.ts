import { logger } from '..'
import { RegisterTallyInput } from '../_decorators/RegisterTallyInput.decorator'
import { FreePort, UsePort } from '../_decorators/UsesPort.decorator'
import { Source } from '../_models/Source'
import { TallyInputConfigField } from '../_types/TallyInputConfigField'
import { TallyInput } from './_Source'
import TSLUMD from 'tsl-umd'
import dgram from 'dgram'
import { jspack } from 'jspack'
import { TSL5PacketParser } from '../_helpers/tsl5Packets'

const TSLFields: TallyInputConfigField[] = [{ fieldName: 'port', fieldLabel: 'Port', fieldType: 'port' }]

@RegisterTallyInput('5e0a1d8c', 'TSL 3.1 UDP', '', TSLFields)
export class TSL3UDPSource extends TallyInput {
	private server: any
	constructor(source: Source) {
		super(source)
		this.connected.next(true)

		let port = source.data.port

		UsePort(port, this.source.id)
		this.server = new TSLUMD(port)

		this.server.on('message', (tally) => {
			const busses = []
			if (tally.tally1) {
				busses.push('preview')
			}
			if (tally.tally2) {
				busses.push('program')
			}
			this.setBussesForAddress(tally.address, busses)
			this.sendIndividualTallyData(tally.address, busses)
		})

		this.connected.next(true)
	}

	public exit(): void {
		super.exit()
		this.server.server.close()
		FreePort(this.source.data.port, this.source.id)
		this.connected.next(false)
	}
}

@RegisterTallyInput('dc75100e', 'TSL 3.1 TCP', '', TSLFields)
export class TSL3TCPSource extends TallyInput {
	private server: any
	constructor(source: Source) {
		super(source)

		let port = source.data.port

		UsePort(port, this.source.id)

		this.server = this.listenTCP(port, (socket) => {
			let pending = Buffer.alloc(0) //bytes of a packet that has not fully arrived yet

			socket.on('data', (data: Buffer) => {
				//TCP is a stream: one read can hold several packets, or only part of one
				pending = Buffer.concat([pending, data])

				var messages = []
				let chunkSize = 18

				while (pending.length >= chunkSize) {
					messages.push(pending.subarray(0, chunkSize))
					pending = pending.subarray(chunkSize)
				}
				//a packet starts with 0x80 + address, so any other leftover is not the start of the next one
				if (pending.length > 0 && pending[0] < 0x80) {
					pending = Buffer.alloc(0)
				}

				function getBits(byte) {
					let bits = []

					// Loop through each bit position
					for (let i = 7; i >= 0; i--) {
						// Shift the bits to the right to isolate the current bit
						let bit = (byte >> i) & 1

						// Add the bit to the array
						bits.push(bit)
					}

					return bits
				}

				//parse each message
				for (let buf of messages) {
					//get the control byte
					let controlByte = buf.readUInt8(1)
					let bits = getBits(controlByte)

					//parse the data
					let address = buf.readUInt8(0) - 0x80
					let brightness = bits[2] + bits[1]
					let tally4 = bits[4]
					let tally3 = bits[5]
					let tally2 = bits[6]
					let tally1 = bits[7]

					let label = buf.toString('utf8', 2).trim()

					this.renameAddress(address.toString(), address.toString(), label)

					const busses = []
					if (tally1) {
						busses.push('preview')
					}
					if (tally2) {
						busses.push('program')
					}
					//add support here for tally3 and tally4

					this.setBussesForAddress(address.toString(), busses)
					//this.sendIndividualTallyData(address.toString(), busses);
					this.sendTallyData()
				}
			})
		})
	}

	public exit(): void {
		super.exit()
		this.server.close(() => {})
		FreePort(this.source.data.port, this.source.id)
		this.connected.next(false)
	}
}

export class TSL5DataParser {
	public static parseTSL5Data(data) {
		let tallyobj: any = {}

		var cursor = 0

		//Message Format
		const _PBC = 2 //bytes
		const _VAR = 1
		const _FLAGS = 1
		const _SCREEN = 2
		const _INDEX = 2
		const _CONTROL = 2

		//Display Data
		const _LENGTH = 2

		tallyobj.PBC = jspack.Unpack('<H', data, cursor)
		cursor += _PBC

		tallyobj.VAR = jspack.Unpack('<B', data, cursor)
		cursor += _VAR

		tallyobj.FLAGS = jspack.Unpack('<B', data, cursor)
		cursor += _FLAGS

		tallyobj.SCREEN = jspack.Unpack('<H', data, cursor)
		cursor += _SCREEN

		tallyobj.INDEX = jspack.Unpack('<H', data, cursor)
		cursor += _INDEX

		tallyobj.CONTROL = jspack.Unpack('<H', data, cursor)
		cursor += _CONTROL

		tallyobj.control = {}
		tallyobj.control.rh_tally = (tallyobj.CONTROL >> 0) & 0b11
		tallyobj.control.text_tally = (tallyobj.CONTROL >> 2) & 0b11
		tallyobj.control.lh_tally = (tallyobj.CONTROL >> 4) & 0b11
		tallyobj.control.brightness = (tallyobj.CONTROL >> 6) & 0b11
		tallyobj.control.reserved = (tallyobj.CONTROL >> 8) & 0b1111111
		tallyobj.control.control_data = (tallyobj.CONTROL >> 15) & 0b1

		var LENGTH = jspack.Unpack('<H', data, cursor)
		cursor += _LENGTH

		tallyobj.TEXT = jspack.Unpack('s'.repeat(LENGTH), data, cursor).join('')
		return tallyobj
	}
}

class TSL5Base extends TallyInput {
	//Decodes a single 2-bit TSL 5.0 tally value into its preview/program state.
	//0 = off, 1 = program (red), 2 = preview (green), 3 = both.
	private static decodeTallyBusState(value: number): { inPreview: number; inProgram: number } {
		switch (value) {
			case 1:
				return { inPreview: 0, inProgram: 1 }
			case 2:
				return { inPreview: 1, inProgram: 0 }
			case 3:
				return { inPreview: 1, inProgram: 1 }
			case 0:
			default:
				return { inPreview: 0, inProgram: 0 }
		}
	}

	protected processTSL5Tally(data: Buffer) {
		//a packet can hold several display messages. PBC says where they end, but always read the first one
		const end = data.length >= 2 ? 2 + data.readUInt16LE(0) : 0
		let offset = 6

		while (data.length >= offset + 6 && (offset === 6 || end >= offset + 6)) {
			//screen control and control data are not defined by the protocol, and are not tallies
			if (data[3] & 0b10 || data[offset + 3] & 0x80) return

			const nextOffset = offset + 6 + data.readUInt16LE(offset + 4)
			if (nextOffset > data.length) return //the text is cut off

			this.processTSL5DisplayMessage(Buffer.concat([data.subarray(0, 6), data.subarray(offset, nextOffset)]))
			offset = nextOffset
		}
	}

	//Takes a packet with exactly one display message.
	private processTSL5DisplayMessage(data: Buffer) {
		let tallyobj: any = TSL5DataParser.parseTSL5Data(data)

		if (tallyobj.TEXT !== '') {
			this.renameAddress(tallyobj.INDEX[0].toString(), tallyobj.INDEX[0].toString(), tallyobj.TEXT.toString().trim())
		}

		//Some TSL 5.0 senders (e.g. Panasonic Kairos) only pulse text_tally briefly
		//around a cut and drive their steady-state on-air indication through
		//rh_tally/lh_tally instead, so all three fields are combined with OR logic.
		const rhState = TSL5Base.decodeTallyBusState(tallyobj.control.rh_tally)
		const textState = TSL5Base.decodeTallyBusState(tallyobj.control.text_tally)
		const lhState = TSL5Base.decodeTallyBusState(tallyobj.control.lh_tally)

		const inPreview = rhState.inPreview || textState.inPreview || lhState.inPreview
		const inProgram = rhState.inProgram || textState.inProgram || lhState.inProgram

		const busses = []
		if (inPreview) {
			busses.push('preview')
		}
		if (inProgram) {
			busses.push('program')
		}
		this.setBussesForAddress(tallyobj.INDEX[0].toString(), busses)
		this.sendIndividualTallyData(tallyobj.INDEX[0].toString(), busses)
	}
}

@RegisterTallyInput('54237da7', 'TSL 5.0 UDP', '', TSLFields)
export class TSL5UDPSource extends TSL5Base {
	private server: any
	constructor(source: Source) {
		super(source)
		let port = source.data.port

		UsePort(port, this.source.id)
		this.server = dgram.createSocket('udp4')

		this.server.on('error', (err) => {
			logger(`Source: ${source.name} TSL 5.0 UDP Error: ${err}`, 'error')
			this.connected.next(false)
		})

		this.server.on('listening', () => {
			this.connected.next(true)
		})

		this.server.on('message', (message) => {
			this.processTSL5Tally(message)
		})

		this.server.bind(port)
	}

	public exit(): void {
		super.exit()
		this.server.close()
		FreePort(this.source.data.port, this.source.id)
		this.connected.next(false)
	}
}

@RegisterTallyInput('560d3065', 'TSL 5.0 TCP', '', TSLFields)
export class TSL5TCPSource extends TSL5Base {
	private server: any
	constructor(source: Source) {
		super(source)

		let port = source.data.port

		UsePort(port, this.source.id)
		this.server = this.listenTCP(port, (socket) => {
			const parser = new TSL5PacketParser()

			socket.on('data', (data: Buffer) => {
				for (const packet of parser.push(data)) {
					this.processTSL5Tally(packet)
				}
			})
		})
	}

	public exit(): void {
		super.exit()
		this.server.close(() => {})
		FreePort(this.source.data.port, this.source.id)
		this.connected.next(false)
	}
}
