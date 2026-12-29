import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
	findReturningClient,
	handOverId,
	isSocketAlive,
	recallId,
	rememberId,
} from '../src/_helpers/listenerIdentity.ts'

const entry = (overrides) => ({
	id: 'id1',
	internalId: 'A1B2C3D4E5F6',
	listenerType: 'm5Atom-D4E5F6',
	deviceId: 'cam1',
	ipAddress: '10.0.0.1',
	socketId: 'old',
	inactive: true,
	datetime_inactive: 1,
	...overrides,
})
const incoming = (overrides) => ({
	internalId: 'A1B2C3D4E5F6',
	listenerType: 'm5Atom-D4E5F6',
	deviceId: 'cam1',
	ipAddress: '10.0.0.1',
	...overrides,
})
const matchId = (clients, client) => findReturningClient(clients, client, 'new').match?.id

test('a client is recognised on a new IP and after reassignment', () => {
	assert.equal(matchId([entry()], incoming({ ipAddress: '10.0.0.9' })), 'id1')
	assert.equal(matchId([entry()], incoming({ deviceId: 'cam2' })), 'id1')
	assert.equal(matchId([entry()], incoming({ deviceId: 'cam2', ipAddress: '10.0.0.9' })), 'id1')
})

test('a live entry is reported as contested, never matched', () => {
	const live = entry({ inactive: false })
	assert.deepEqual(findReturningClient([live], incoming(), 'new'), { contested: [live] })
})

test('registering again on the same socket keeps the entry', () => {
	const live = entry({ inactive: false })
	assert.equal(findReturningClient([live], incoming({ deviceId: 'cam2' }), 'old').match, live)
})

test('several groups on one socket stay separate', () => {
	const group = (id) => ({ internalId: id, listenerType: `relay_uuid_${id}` })
	const clients = [entry({ id: 'g1', inactive: false, ...group('1') })]
	assert.deepEqual(findReturningClient(clients, incoming(group('2')), 'old'), { match: undefined, contested: [] })
})

test('the same group id on two boxes does not match', () => {
	const client = entry({ internalId: '1', listenerType: 'relay_boxA_1' })
	assert.equal(matchId([client], incoming({ internalId: '1', listenerType: 'relay_boxB_1' })), undefined)
})

test('a returning clone takes the entry with its own address', () => {
	const clients = [
		entry({ id: 'a', ipAddress: '10.0.0.1' }),
		entry({ id: 'b', ipAddress: '10.0.0.2', datetime_inactive: 2 }),
	]
	assert.equal(matchId(clients, incoming({ ipAddress: '10.0.0.1' })), 'a')
	assert.equal(matchId(clients, incoming({ ipAddress: '10.0.0.2' })), 'b')
	assert.equal(matchId([entry({ id: 'live', inactive: false }), clients[1]], incoming()), 'b')
})

test('old firmware still matches on device, type and IP only', () => {
	const old = entry({ internalId: 'id1' })
	const client = incoming({ internalId: undefined })
	assert.equal(matchId([old], client), 'id1')
	assert.equal(matchId([old], { ...client, ipAddress: '10.0.0.9' }), undefined)
	assert.equal(matchId([old], { ...client, deviceId: 'cam2' }), undefined)
	assert.equal(matchId([entry({ internalId: 'id1', inactive: false })], client), undefined)
})

test('a listener keeps its id when its firmware starts sending an internalId', () => {
	assert.equal(matchId([entry({ internalId: 'id1' })], incoming()), 'id1')
})

test('the fallback never crosses two different internalIds', () => {
	const client = entry({ internalId: 'x', listenerType: 'client' })
	assert.equal(matchId([client], incoming({ internalId: 'y', listenerType: 'client' })), undefined)
	assert.equal(matchId([client], incoming({ internalId: undefined, listenerType: 'client' })), undefined)
})

test('a server-assigned internalId cannot be claimed from elsewhere', () => {
	const old = entry({ internalId: 'id1' })
	assert.equal(matchId([old], incoming({ internalId: 'id1', ipAddress: '10.0.0.9' })), undefined)
})

test('malformed internalIds are ignored', () => {
	for (const internalId of [null, '', {}, [], true]) {
		assert.equal(matchId([entry({ internalId })], incoming({ internalId, ipAddress: '10.0.0.9' })), undefined)
	}
})

test('clients relayed from the cloud are never matched', () => {
	assert.equal(matchId([entry({ cloudConnection: true })], incoming()), undefined)
	assert.equal(matchId([entry({ cloudConnection: true, internalId: 'id1' })], incoming()), undefined)
})

test('handOverId moves the id only while the old entry is still gone', () => {
	const previous = entry()
	const successor = entry({ id: 'id2', inactive: false, socketId: 'new' })
	const clients = [previous, successor]

	previous.inactive = false
	assert.equal(handOverId(clients, previous, successor), false)
	assert.equal(clients.length, 2)

	previous.inactive = true
	assert.equal(handOverId(clients, previous, successor), true)
	assert.deepEqual(clients, [successor])
	assert.equal(successor.id, 'id1')
	assert.equal(handOverId(clients, previous, successor), false)
})

test('two quick power cycles end with the original id', () => {
	const [a, b, c] = ['id1', 'id2', 'id3'].map((id) => entry({ id }))
	for (const order of [
		[
			[a, b],
			[a, c],
			[b, c],
		],
		[
			[b, c],
			[a, b],
			[a, c],
		],
	]) {
		const copies = new Map([a, b, c].map((client) => [client, { ...client }]))
		const clients = [...copies.values()]
		for (const [previous, successor] of order) handOverId(clients, copies.get(previous), copies.get(successor))
		assert.deepEqual(
			clients.map((client) => client.id),
			['id1'],
		)
	}
})

test('an expired id is remembered, and given out once', () => {
	rememberId(entry())
	rememberId(entry({ id: 'anon', internalId: 'anon', listenerType: 'web' }))
	assert.equal(recallId('m5Atom-D4E5F6', 'other'), undefined)
	assert.equal(recallId('web', 'anon'), undefined)
	assert.equal(recallId('m5Atom-D4E5F6', 'A1B2C3D4E5F6'), 'id1')
	assert.equal(recallId('m5Atom-D4E5F6', 'A1B2C3D4E5F6'), undefined)
})

function fakeSocket(answers) {
	const ws = new EventEmitter()
	ws.ping = () => answers && setImmediate(() => ws.emit('pong'))
	const socket = new EventEmitter()
	socket.conn = new EventEmitter()
	socket.conn.transport = { name: 'websocket', socket: ws }
	return socket
}

test('isSocketAlive tells an answering socket from a dead one', async () => {
	assert.equal(await isSocketAlive(fakeSocket(true), 1000), true)
	assert.equal(await isSocketAlive(fakeSocket(false), 10), false)

	const closing = fakeSocket(false)
	const result = isSocketAlive(closing, 1000)
	closing.emit('disconnect')
	assert.equal(await result, false)
	assert.equal(closing.listenerCount('disconnect'), 0)
})
