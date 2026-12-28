// Starts bin/tallyarbiter, the file behind the published `tallyarbiter` command,
// and checks that the server answers over HTTP. Run `npm run build` first.
const { spawn } = require('child_process')
const fs = require('fs')
const net = require('net')
const os = require('os')
const path = require('path')

const root = path.resolve(__dirname, '..')
const { version } = require('../package.json')

const START_TIMEOUT_MS = 60000
const REQUEST_TIMEOUT_MS = 2000
const POLL_INTERVAL_MS = 250
const STOP_TIMEOUT_MS = 5000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function getFreePort() {
	return new Promise((resolve, reject) => {
		const server = net.createServer()
		server.once('error', reject)
		server.listen(0, () => {
			const { port } = server.address()
			server.close(() => resolve(port))
		})
	})
}

async function get(url) {
	const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
	const body = await response.text()
	if (!response.ok) throw new Error(`${url} returned ${response.status}: ${body}`)
	return body
}

async function main() {
	const port = await getFreePort()
	// The server keeps its config and logs under APPDATA, so this leaves any real
	// Tally Arbiter config on the machine alone.
	const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'tallyarbiter-smoke-'))

	// A file rather than a pipe: a crashing process can exit before a pipe is
	// drained, which would lose the end of the log, where the error message is.
	const logPath = path.join(appData, 'smoke-test.log')
	const logFile = fs.openSync(logPath, 'w')
	let exitReason

	const child = spawn(process.execPath, [path.join(root, 'bin', 'tallyarbiter')], {
		cwd: appData,
		env: { ...process.env, APPDATA: appData, PORT: String(port) },
		stdio: ['ignore', logFile, logFile],
	})
	const exited = new Promise((resolve) => {
		child.once('error', (error) => {
			exitReason = `could not be started: ${error.message}`
			resolve()
		})
		child.once('exit', (code, signal) => {
			exitReason = exitReason || `exited early with ${signal ? `signal ${signal}` : `code ${code}`}`
			resolve()
		})
	})

	// Covers this script itself being interrupted.
	process.once('exit', () => child.kill('SIGKILL'))
	process.once('SIGINT', () => process.exit(130))
	process.once('SIGTERM', () => process.exit(143))

	try {
		const deadline = Date.now() + START_TIMEOUT_MS
		let lastError
		let healthy = false

		while (!healthy) {
			if (exitReason) throw new Error(`The CLI ${exitReason}.`)
			if (Date.now() > deadline) {
				throw new Error(`No answer on port ${port} after ${START_TIMEOUT_MS / 1000}s. Last error: ${lastError}`)
			}
			try {
				// /health and /version do not need ui-dist, which a fresh checkout lacks.
				await get(`http://127.0.0.1:${port}/health`)
				healthy = true
			} catch (error) {
				lastError = error.cause || error
				await Promise.race([sleep(POLL_INTERVAL_MS), exited])
			}
		}

		const served = JSON.parse(await get(`http://127.0.0.1:${port}/version`)).version
		if (served !== version) throw new Error(`/version returned ${served}, expected ${version}.`)

		console.log(`The CLI started on Node ${process.version} and served version ${served} on port ${port}.`)
	} catch (error) {
		console.error(`CLI smoke test failed on Node ${process.version}: ${error.message}`)
		// Node prints the offending source line on a crash, which is huge in minified code.
		const log = fs.readFileSync(logPath, 'utf8').trim()
		const clipped = log.replace(/^(.{500}).+$/gm, '$1 [...]')
		console.error(`--- Server log ---\n${clipped || '(empty)'}\n--- End of server log ---`)
		process.exitCode = 1
	} finally {
		child.kill('SIGTERM')
		await Promise.race([exited, sleep(STOP_TIMEOUT_MS)])
		if (!exitReason) {
			child.kill('SIGKILL')
			await exited
		}
		fs.closeSync(logFile)
		fs.rmSync(appData, { recursive: true, force: true })
	}
}

main()
	.catch((error) => {
		console.error(error)
		process.exitCode = 1
	})
	.finally(() => process.exit())
