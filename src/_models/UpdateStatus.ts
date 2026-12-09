/**
 * What the server knows about newer TallyArbiter releases.
 *
 * Produced by the periodic GitHub release check (`_helpers/updateCheck.ts`) and
 * pushed to clients over the `update_status` socket event.
 */
export interface UpdateStatus {
	//false when the check has been turned off; the UI then hides everything but the switch
	enabled: boolean
	currentVersion: string
	latestVersion?: string
	updateAvailable: boolean
	releaseUrl?: string
	//ISO timestamp the release was published
	publishedAt?: string
	//ISO timestamp of the last completed attempt, successful or not
	lastCheckedAt?: string
	checking: boolean
	//last failure reason, cleared by the next successful check
	error?: string
}
