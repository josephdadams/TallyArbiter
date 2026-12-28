/**
 * Version comparison for the update check.
 *
 * Deliberately dependency-free: TallyArbiter ships no semver library on the server
 * side, the versions involved are its own release tags, and keeping this free of
 * imports means it can be exercised on its own without dragging the server
 * entrypoint in.
 */

interface ParsedVersion {
	core: number[]
	//semver pre-release suffix, e.g. the "beta.1" of 3.5.0-beta.1
	prerelease: string | undefined
}

function parseVersion(version: string | undefined): ParsedVersion | undefined {
	if (typeof version !== 'string') return undefined
	//tags are published as v3.4.1 while package.json carries a bare 3.4.1
	const cleaned = version.trim().replace(/^v/i, '')
	if (!cleaned) return undefined
	//build metadata (+sha) never affects precedence, so drop it before anything else
	const [withoutBuild] = cleaned.split('+')
	const [corePart, ...prereleaseParts] = withoutBuild.split('-')
	const core = corePart.split('.').map((part) => Number(part))
	if (core.length === 0 || core.some((part) => !Number.isInteger(part) || part < 0)) return undefined
	return { core, prerelease: prereleaseParts.length ? prereleaseParts.join('-') : undefined }
}

/**
 * Compares two version strings, returning a negative number when `a` is older than
 * `b`, 0 when they are equivalent and a positive number when `a` is newer.
 * Returns undefined when either version cannot be understood, so callers can tell
 * "older" apart from "no idea" -- a dev build reporting a version of `unknown`
 * must not be reported as out of date.
 */
export function compareVersions(a: string | undefined, b: string | undefined): number | undefined {
	const left = parseVersion(a)
	const right = parseVersion(b)
	if (!left || !right) return undefined

	const length = Math.max(left.core.length, right.core.length)
	for (let i = 0; i < length; i++) {
		//1.2 and 1.2.0 are the same version, so a missing segment reads as 0
		const diff = (left.core[i] ?? 0) - (right.core[i] ?? 0)
		if (diff !== 0) return diff < 0 ? -1 : 1
	}

	//same core: a pre-release precedes its own release (3.5.0-beta.1 < 3.5.0)
	if (left.prerelease === right.prerelease) return 0
	if (left.prerelease === undefined) return 1
	if (right.prerelease === undefined) return -1
	return left.prerelease < right.prerelease ? -1 : left.prerelease > right.prerelease ? 1 : 0
}

/** True only when `latest` is definitely newer than `current`. */
export function isNewerVersion(latest: string | undefined, current: string | undefined): boolean {
	const comparison = compareVersions(latest, current)
	return comparison !== undefined && comparison > 0
}
