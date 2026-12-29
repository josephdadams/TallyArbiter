import test from 'node:test'
import assert from 'node:assert/strict'
import { ContributionTallyFrameParser } from '../src/_helpers/contributionTallyFrames.ts'

const message = (command, data) => [command, command, ...data]
const parse = (...chunks) => {
	const parser = new ContributionTallyFrameParser()
	return chunks.flatMap((chunk) => parser.push(Buffer.from(chunk)))
}

const outputs = message(0xb1, [1, 0, 2, 0xff, 3, 4, 5, 6, 7, 128])
const me = message(0x81, Array(23).fill(9))
const name = message(0xc1, [4, ...Buffer.from('CAM 4'.padEnd(18, '\0'))])
const update = message(0xd2, [])
const stream = [...outputs, ...me, ...name, ...update, ...outputs]

test('several messages in one packet are all parsed', () => {
	assert.deepEqual(
		parse(stream).map((f) => [f.commandCode, f.instanceID, f.data.length]),
		[
			[0xb, 1, 10],
			[0x8, 1, 23],
			[0xc, 1, 19],
			[0xd, 2, 0],
			[0xb, 1, 10],
		],
	)
})

test('a stream split at any point gives the same frames', () => {
	const whole = parse(stream)
	for (let i = 1; i < stream.length; i++) {
		assert.deepEqual(parse(stream.slice(0, i), stream.slice(i)), whole, `split at ${i}`)
	}
	assert.deepEqual(parse(...stream.map((byte) => [byte])), whole)
})

test('a frame is only returned once it is complete', () => {
	const parser = new ContributionTallyFrameParser()
	assert.deepEqual(parser.push(Buffer.from(outputs.slice(0, -1))), [])
	assert.equal(parser.push(Buffer.from(outputs.slice(-1))).length, 1)
})

test('joining mid-message, unknown commands and lost bytes do not lose the next message', () => {
	const expected = parse(outputs)
	assert.deepEqual(parse([...outputs.slice(5), ...outputs]), expected)
	assert.deepEqual(parse([...message(0xe1, [1, 2, 3]), ...outputs]), expected)
	assert.deepEqual(parse([...outputs.slice(0, 7), ...outputs]), expected)
})
