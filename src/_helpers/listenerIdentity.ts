import type { ListenerClient } from '../_models/ListenerClient'

/**
 * Recognising a listener client that has been here before, so that the `id` other
 * software has stored for it (Companion buttons, for one) keeps working.
 *
 * A client may send an `internalId` when it registers. On its own that is not an
 * identity: the relay and GPO listeners send a group id such as "1", which every
 * box uses. Together with the `listenerType` it is, because those listeners put
 * their own clientUUID in the type, and the firmware puts part of its MAC there.
 *
 * Two boxes can still present the same pair (a cloned SD card keeps the clientUUID)
 * and nothing authenticates it, so a match never displaces a client that is still
 * alive. The worst a false claim can do is inherit the id of a client that is gone.
 */

type InternalId = string | number

export interface IncomingListenerClient {
	internalId?: unknown
	listenerType: string
	deviceId: string
	ipAddress: string
}

function isInternalId(value: unknown): value is InternalId {
	return (typeof value === 'string' && value !== '') || typeof value === 'number'
}

//a client that sends no internalId is given its own `id` as one, which identifies nothing
function suppliedInternalId(client: ListenerClient): InternalId | undefined {
	return isInternalId(client.internalId) && client.internalId !== client.id ? client.internalId : undefined
}

function isSameIdentity(client: ListenerClient, listenerType: string, internalId: InternalId): boolean {
	//clients relayed by a cloud connection belong to the server that relayed them
	return !client.cloudConnection && client.listenerType === listenerType && suppliedInternalId(client) === internalId
}

//clones share an identity, so more than one entry can fit: take the one that also
//matches on address, then device, then the one that was here most recently
function bestMatch(candidates: ListenerClient[], incoming: IncomingListenerClient): ListenerClient | undefined {
	const score = (client: ListenerClient) =>
		(client.ipAddress === incoming.ipAddress ? 2 : 0) + (client.deviceId === incoming.deviceId ? 1 : 0)
	return [...candidates].sort(
		(a, b) => score(b) - score(a) || (b.datetime_inactive ?? 0) - (a.datetime_inactive ?? 0),
	)[0]
}

/**
 * `match` is the entry the incoming client should take over: a disconnected one, or its
 * own when it registers again on the connection it has (the relay listener does that
 * after its groups are edited). When there is none, `contested` lists entries with the same identity on other sockets that
 * have not disconnected: either live clones, or this same client from before a power
 * cut the server has yet to notice. Only checking those sockets can tell.
 */
export function findReturningClient(
	clients: ListenerClient[],
	incoming: IncomingListenerClient,
	socketId: string,
): { match?: ListenerClient; contested: ListenerClient[] } {
	const { internalId, listenerType } = incoming

	if (isInternalId(internalId)) {
		const same = clients.filter((client) => isSameIdentity(client, listenerType, internalId))
		const match =
			same.find((client) => !client.inactive && client.socketId === socketId) ??
			bestMatch(
				same.filter((client) => client.inactive),
				incoming,
			)
		if (match) return { match, contested: [] }
		if (same.length > 0) return { contested: same }
	}

	//firmware that sends no internalId, or its first connection after being updated to
	//one that does. An entry carrying some other internalId is a different client.
	const match = bestMatch(
		clients.filter(
			(client) =>
				client.inactive &&
				!client.cloudConnection &&
				suppliedInternalId(client) === undefined &&
				client.deviceId === incoming.deviceId &&
				client.listenerType === listenerType &&
				client.ipAddress === incoming.ipAddress,
		),
		incoming,
	)
	return { match, contested: [] }
}

/**
 * Moves the id of `previous`, now known to be gone, to `successor`, and drops the
 * `previous` entry. Does nothing if either changed hands while that was being checked.
 */
export function handOverId(clients: ListenerClient[], previous: ListenerClient, successor: ListenerClient): boolean {
	if (!previous.inactive || !clients.includes(previous) || !clients.includes(successor)) return false
	clients.splice(clients.indexOf(previous), 1)
	successor.id = previous.id
	return true
}

//Disconnected clients drop off the list after an hour, but a rig can be off for longer
//than that. Bounded, since anyone can register a client.
const MAX_REMEMBERED_IDS = 500
const rememberedIds = new Map<string, string>()

export function rememberId(client: ListenerClient): void {
	const internalId = suppliedInternalId(client)
	if (internalId === undefined || client.cloudConnection) return
	rememberedIds.set(JSON.stringify([client.listenerType, internalId]), client.id)
	if (rememberedIds.size > MAX_REMEMBERED_IDS) {
		rememberedIds.delete(rememberedIds.keys().next().value)
	}
}

/** Returns the id at most once, so that two clones cannot both be given it. */
export function recallId(listenerType: string, internalId: unknown): string | undefined {
	const key = JSON.stringify([listenerType, internalId])
	const id = rememberedIds.get(key)
	rememberedIds.delete(key)
	return id
}

/**
 * Whether the client behind a socket still answers. A device that lost power never
 * closes its connection, and the regular heartbeat takes up to 45 seconds to notice.
 *
 * This uses a WebSocket ping rather than a Socket.IO one because the firmware speaks
 * Engine.IO 3, where a heartbeat sent by the server makes a live client drop off.
 * Over long polling there is no such ping, so it waits for the regular heartbeat.
 */
export function isSocketAlive(socket: any, timeoutMs: number): Promise<boolean> {
	return new Promise((resolve) => {
		const transport = socket.conn.transport
		const ws = transport?.name === 'websocket' ? transport.socket : undefined
		let timer: ReturnType<typeof setTimeout> | undefined

		const finish = (alive: boolean) => {
			clearTimeout(timer)
			socket.off('disconnect', onGone)
			socket.conn.off('heartbeat', onAlive)
			ws?.off?.('pong', onAlive)
			resolve(alive)
		}
		const onAlive = () => finish(true)
		const onGone = () => finish(false)

		socket.on('disconnect', onGone)
		socket.conn.on('heartbeat', onAlive)
		if (typeof ws?.ping === 'function') {
			ws.on('pong', onAlive)
			timer = setTimeout(onGone, timeoutMs)
			ws.ping()
		}
	})
}
