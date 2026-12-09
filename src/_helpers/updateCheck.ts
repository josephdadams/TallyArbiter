import axios from 'axios'
import { logger } from '..'
import { Config } from '../_models/Config'
import { UpdateStatus } from '../_models/UpdateStatus'
import { isNewerVersion } from './version'

export { UpdateStatus }

/**
 * Periodic "is there a newer release?" check against the GitHub releases API.
 *
 * The desktop (Electron) build has always had this through electron-updater, but
 * installs run from npm, Docker or a Raspberry Pi image had no way of knowing they
 * were behind. This gives the web UI the same information without ever installing
 * anything itself: it only ever reads the latest release and reports it.
 *
 * Nothing about the install is sent upstream -- it is a plain unauthenticated GET,
 * and the whole thing can be switched off from the About page for air-gapped
 * installs (see `isUpdateCheckEnabled`).
 */

const RELEASES_API_URL = 'https://api.github.com/repos/josephdadams/TallyArbiter/releases/latest'

//GitHub allows 60 unauthenticated requests an hour per IP, so stay well clear of it:
//releases land every few weeks, twice a day is plenty.
const CHECK_INTERVAL = 12 * 60 * 60 * 1000
//a failed check is usually "this box has no internet yet", so retry sooner than the
//regular interval but not so often that a permanently offline install spams its log
const RETRY_INTERVAL = 60 * 60 * 1000
const REQUEST_TIMEOUT = 10000
//floor between user-triggered checks, so holding down the About page button cannot
//burn through the rate limit
const MANUAL_CHECK_COOLDOWN = 30 * 1000

/**
 * Update checking is on by default: a config written before this option existed has
 * no `update_check_enabled` key, and those installs should start checking. Only an
 * explicit `false` turns it off, matching how `chat_enabled` behaves.
 */
export function isUpdateCheckEnabled(config: Pick<Config, 'update_check_enabled'> | undefined | null): boolean {
	return config?.update_check_enabled !== false
}

let status: UpdateStatus = {
	enabled: true,
	currentVersion: 'unknown',
	updateAvailable: false,
	checking: false,
}

let timer: NodeJS.Timeout | undefined
let inFlight: Promise<UpdateStatus> | undefined
let lastManualCheck = 0
//an install with no route to the internet fails every single time; the first failure
//is worth an error in the log, the hundredth after it is just noise
let consecutiveFailures = 0
let emitStatus: (status: UpdateStatus) => void = () => {}

export function getUpdateStatus(): UpdateStatus {
	return { ...status }
}

function setStatus(changes: Partial<UpdateStatus>) {
	status = { ...status, ...changes }
	emitStatus(getUpdateStatus())
}

function scheduleNextCheck(delay: number) {
	if (timer) clearTimeout(timer)
	if (!status.enabled) return
	timer = setTimeout(() => {
		void runCheck()
	}, delay)
	//a pending check must never hold the process open on its own
	timer.unref?.()
}

async function runCheck(): Promise<UpdateStatus> {
	if (inFlight) return inFlight

	setStatus({ checking: true })
	inFlight = (async () => {
		try {
			const response = await axios.get(RELEASES_API_URL, {
				timeout: REQUEST_TIMEOUT,
				headers: {
					Accept: 'application/vnd.github+json',
					//GitHub requires a User-Agent; it identifies the software, not the install
					'User-Agent': `TallyArbiter/${status.currentVersion}`,
				},
				validateStatus: (code) => code === 200,
			})

			const release = response.data || {}
			const latestVersion = typeof release.tag_name === 'string' ? release.tag_name.replace(/^v/i, '') : undefined
			const updateAvailable = isNewerVersion(latestVersion, status.currentVersion)

			setStatus({
				latestVersion,
				updateAvailable,
				releaseUrl: typeof release.html_url === 'string' ? release.html_url : undefined,
				publishedAt: typeof release.published_at === 'string' ? release.published_at : undefined,
				lastCheckedAt: new Date().toISOString(),
				error: undefined,
			})
			consecutiveFailures = 0

			if (updateAvailable) {
				logger(`TallyArbiter ${latestVersion} is available (this server is running ${status.currentVersion}).`, 'info')
			} else {
				logger(`Update check complete, this server is up to date (${status.currentVersion}).`, 'info-quiet')
			}
			scheduleNextCheck(CHECK_INTERVAL)
		} catch (error: any) {
			const message = error?.message || 'Could not reach the update server.'
			setStatus({ lastCheckedAt: new Date().toISOString(), error: message })
			logger(`Could not check for updates: ${message}`, consecutiveFailures === 0 ? 'error' : 'info-quiet')
			consecutiveFailures++
			scheduleNextCheck(RETRY_INTERVAL)
		} finally {
			setStatus({ checking: false })
			inFlight = undefined
		}
		return getUpdateStatus()
	})()

	return inFlight
}

/**
 * Starts the periodic check. `emit` is called whenever the status changes so the
 * server can push it to connected clients.
 */
export function startUpdateChecks(
	currentVersion: string,
	config: Pick<Config, 'update_check_enabled'>,
	emit: (status: UpdateStatus) => void,
) {
	emitStatus = emit
	consecutiveFailures = 0
	status = {
		enabled: isUpdateCheckEnabled(config),
		currentVersion,
		updateAvailable: false,
		checking: false,
	}
	if (!status.enabled) {
		logger('Automatic update checks are disabled.', 'info-quiet')
		return
	}
	//a few seconds in, so a server that is still wiring up sources isn't competing
	//with this for the network on a slow box
	scheduleNextCheck(5000)
}

/** Flips the check on or off at runtime, starting or stopping the timer with it. */
export function setUpdateCheckEnabled(enabled: boolean) {
	if (status.enabled === enabled) return
	setStatus({ enabled })
	if (enabled) {
		scheduleNextCheck(0)
	} else {
		if (timer) clearTimeout(timer)
		timer = undefined
		//stale "an update is waiting" state shouldn't outlive the switch being turned off
		setStatus({ updateAvailable: false, latestVersion: undefined, releaseUrl: undefined, error: undefined })
	}
}

/** User-triggered check from the About page. Rate limited and never throws. */
export async function checkForUpdatesNow(): Promise<UpdateStatus> {
	if (!status.enabled) return getUpdateStatus()
	if (inFlight) return inFlight
	const now = Date.now()
	if (now - lastManualCheck < MANUAL_CHECK_COOLDOWN) return getUpdateStatus()
	lastManualCheck = now
	return runCheck()
}

/** Test/shutdown hook: stops the timer so nothing is left pending. */
export function stopUpdateChecks() {
	if (timer) clearTimeout(timer)
	timer = undefined
}
