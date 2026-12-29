import test from 'node:test'
import assert from 'node:assert/strict'
import { TSL5PacketParser } from '../src/_helpers/tsl5Packets.ts'

const u16 = (n) => [n & 0xff, n >> 8]
const message = (index, text) => [...u16(index), 0x01, 0, ...u16(text.length), ...Buffer.from(text)]
const packet = (messages, { flags = 0, pbc } = {}) => {
	const body = [0, flags, 0, 0, ...messages.flat()]
	return [...u16(pbc ?? body.length), ...body]
}
const wrap = (bytes) => [0xfe, 0x02, ...bytes.flatMap((b) => (b === 0xfe ? [b, b] : [b]))]
const parse = (...chunks) => {
	const parser = new TSL5PacketParser()
	return chunks.flatMap((chunk) => parser.push(Buffer.from(chunk))).map((p) => [...p])
}

const packets = [
	packet([message(1, 'CAM 1')]),
	packet([message(0x02fe, ''), message(0xfefe, 'CAM 2'), message(3, 'x'.repeat(16))]),
	packet([message(4, 'x'.repeat(244))]), // PBC of 0x00FE
	packet([message(5, '')]),
]

for (const [form, stream] of [
	['unwrapped', packets.flat()],
	['wrapped', packets.flatMap(wrap)],
]) {
	test(`${form}: joined packets, split at any point`, () => {
		assert.deepEqual(parse(stream), packets)
		for (let i = 1; i < stream.length; i++) {
			assert.deepEqual(parse(stream.slice(0, i), stream.slice(i)), packets, `split at ${i}`)
		}
		assert.deepEqual(parse(...stream.map((byte) => [byte])), packets)
	})
}

test('an unwrapped packet whose PBC looks like DLE/STX is not taken as wrapped', () => {
	const long = packet([message(1, 'x'.repeat(0x02fe - 10))])
	assert.deepEqual(long.slice(0, 2), [0xfe, 0x02])
	assert.deepEqual(parse([...long, ...packets[0]]), [long, packets[0]])
})

test('an unwrapped sender with a wrong PBC still works', () => {
	for (const pbc of [0, 17, 0x0f00]) {
		const wrong = packet([message(1, 'CAM 1')], { pbc })
		assert.deepEqual(parse(wrong, [...wrong, ...wrong]), [wrong, wrong, wrong], `PBC ${pbc}`)
	}
})

test('unwrapped: a read of whole packets recovers from stray bytes', () => {
	assert.deepEqual(parse([...packets[0], 0x0d, 0x0a], packets[1]), [packets[0], packets[1]])
})

test('wrapped: a packet that lost its tail does not swallow the next one', () => {
	assert.deepEqual(parse([...wrap(packets[0]).slice(0, -2), ...wrap(packets[1])]), [packets[1]])
})

test('screen control and control data are framed by PBC', () => {
	const screenControl = packet([[1, 2, 3]], { flags: 0b10 })
	const controlData = packet([[1, 0, 0, 0x80, 9]])
	const all = [screenControl, controlData, packets[0]]
	assert.deepEqual(parse(all.flat()), all)
	assert.deepEqual(parse(...all.flat().map((byte) => [byte])), all)
})
