// Splits a TCP stream into TSL 5.0 packets, from the "Protocol V5.0" section of the TSL UMD Protocol
// document: https://tslproducts.com/wp-content/uploads/TSL-UMD-protocol.pdf
//
// A packet is PBC (byte count of what follows), VER, FLAGS, SCREEN, then one or more display messages of
// INDEX, CONTROL, LENGTH, TEXT. Over TCP it may be wrapped: DLE/STX before each packet, and any DLE inside
// it doubled. Byte counts ignore the doubling. Senders use both forms, so the first bytes of a connection
// decide which one it is.

const DLE = 0xfe
const STX = 0x02
const HEADER_LENGTH = 12 // up to and including the first display message's LENGTH
const MIN_DISPLAY_MESSAGE_LENGTH = 6
const MAX_PACKET_LENGTH = 2048

const uint16 = (bytes: number[], offset: number) => bytes[offset] | (bytes[offset + 1] << 8)

const isPlausible = (length: number, firstMessageEnd: number) =>
	length === firstMessageEnd || (length >= firstMessageEnd + MIN_DISPLAY_MESSAGE_LENGTH && length <= MAX_PACKET_LENGTH)

/** Length of the packet at the start of `bytes`, or undefined while too little of it has arrived. */
function packetLength(bytes: number[]): number | undefined {
	if (bytes.length < 4) return undefined
	const length = 2 + uint16(bytes, 0)
	if (bytes[3] & 0b10) return length // screen control data, so there is no LENGTH to check against

	if (bytes.length < 10) return undefined
	if (bytes[9] & 0x80) return length // control data, likewise

	if (bytes.length < HEADER_LENGTH) return undefined
	const firstMessageEnd = HEADER_LENGTH + uint16(bytes, 10)
	// PBC was ignored before, so a sender that gets it wrong (0, counting itself, big-endian) must keep working
	return isPlausible(length, firstMessageEnd) ? length : firstMessageEnd
}

/** Whether `bytes` is exactly one or more complete packets with a correct PBC. */
function isWholePackets(bytes: number[]): boolean {
	while (bytes.length >= HEADER_LENGTH) {
		const length = 2 + uint16(bytes, 0)
		if (!isPlausible(length, HEADER_LENGTH + uint16(bytes, 10)) || length > bytes.length) return false
		bytes = bytes.slice(length)
		if (bytes.length === 0) return true
	}
	return false
}

/** Turns a stream of bytes, split at any point, into complete unwrapped packets. Use one per connection. */
export class TSL5PacketParser {
	private start: number[] = []
	private wrapped: boolean | undefined
	private packet: number[] | null = []
	private afterDLE = false

	public push(chunk: Uint8Array): Buffer[] {
		const packets: Buffer[] = []
		let bytes = [...chunk]

		if (this.wrapped === undefined) {
			this.start = bytes = [...this.start, ...bytes]
			if (bytes.length < 4) return packets
			// An unwrapped packet with a PBC of 0x02FE also starts with DLE/STX, but is followed by two zeros
			this.wrapped = bytes[0] === DLE && bytes[1] === STX && uint16(bytes, 2) !== 0
			if (this.wrapped) this.packet = null
		}

		// Unwrapped packets have no start marker, so this is the only way back in step after stray bytes
		if (!this.wrapped && isWholePackets(bytes)) this.packet = []

		for (const byte of bytes) {
			if (this.wrapped) {
				if (this.afterDLE) {
					this.afterDLE = false
					if (byte === STX) {
						this.packet = [] // if a packet is still open its tail was lost
						continue
					}
					if (byte !== DLE) this.packet?.push(DLE) // the sender did not double it
				} else if (byte === DLE) {
					this.afterDLE = true
					continue
				}
			}
			if (!this.packet) continue // skip until the next DLE/STX

			this.packet.push(byte)
			const length = packetLength(this.packet)
			if (length > MAX_PACKET_LENGTH) {
				this.packet = this.wrapped ? null : []
				if (!this.wrapped) break // not a packet, and nothing marks where the next one starts
			} else if (this.packet.length >= length) {
				packets.push(Buffer.from(this.packet))
				this.packet = this.wrapped ? null : []
			}
		}

		return packets
	}
}
