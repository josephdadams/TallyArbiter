// Framing for the Grass Valley Contribution Tally protocol, from the "Contribution Tally Protocol"
// section of Grass Valley's Switcher Products Protocols Manual (June 2011).
//
// A message is a command byte sent twice, then a fixed number of data bytes. The high nibble of the
// command byte is the command code, the low nibble the instance. There is no checksum or terminator.

export interface ContributionTallyFrame {
	commandCode: number
	instanceID: number
	data: number[]
}

const DATA_LENGTHS: Record<number, number> = {
	0x8: 23, // ME Contribution
	0x9: 21, // External Proc Contribution
	0xa: 3, // Still Store Contribution
	0xb: 10, // Outputs Status
	0xc: 19, // Source Name
	0xd: 0, // Update
}

/** Turns a stream of bytes, split at any point, into complete frames. Use one per connection. */
export class ContributionTallyFrameParser {
	private frame: ContributionTallyFrame | null = null
	private previousByte = 0

	public push(chunk: Uint8Array): ContributionTallyFrame[] {
		const frames: ContributionTallyFrame[] = []

		for (const byte of chunk) {
			// The protocol never has two consecutive data bytes above 128, so a repeated one is always the
			// start of a message. If a frame is still open its tail was lost: drop it rather than letting it
			// swallow the message that follows.
			if (byte > 128 && byte === this.previousByte) {
				this.frame = { commandCode: byte >> 4, instanceID: byte & 0x0f, data: [] }
				this.previousByte = 0
			} else {
				this.frame?.data.push(byte)
				this.previousByte = byte
			}

			if (!this.frame) continue // not in a message; skip until the next one starts

			const length = DATA_LENGTHS[this.frame.commandCode]
			if (length === undefined) {
				this.frame = null // unknown command, so its length is unknown too
			} else if (this.frame.data.length === length) {
				frames.push(this.frame)
				this.frame = null
				this.previousByte = 0
			}
		}

		return frames
	}
}
