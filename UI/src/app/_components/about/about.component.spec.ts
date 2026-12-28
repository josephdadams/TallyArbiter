import { ComponentFixture, TestBed } from '@angular/core/testing'
import { provideRouter } from '@angular/router'

import { AuthService } from 'src/app/_services/auth.service'
import { SocketService } from 'src/app/_services/socket.service'
import { SocketServiceStub } from 'src/app/_testing/socket-service.stub'
import { AboutComponent } from './about.component'

describe('AboutComponent', () => {
	let fixture: ComponentFixture<AboutComponent>
	let socketService: SocketServiceStub
	let authService: AuthService

	const text = () => fixture.nativeElement.textContent as string

	beforeEach(async () => {
		socketService = new SocketServiceStub()
		await TestBed.configureTestingModule({
			imports: [AboutComponent],
			providers: [provideRouter([]), { provide: SocketService, useValue: socketService }],
		}).compileComponents()

		authService = TestBed.inject(AuthService)
		fixture = TestBed.createComponent(AboutComponent)
	})

	it('says the server is current when the check found nothing newer', () => {
		socketService.updateStatus.set({
			enabled: true,
			currentVersion: '3.4.0',
			updateAvailable: false,
			checking: false,
			lastCheckedAt: '2026-01-01T00:00:00.000Z',
		})
		fixture.detectChanges()

		expect(text()).toContain('running the latest release')
	})

	it('names the release and links to it when one is available', () => {
		socketService.updateStatus.set({
			enabled: true,
			currentVersion: '3.4.0',
			latestVersion: '3.5.0',
			updateAvailable: true,
			releaseUrl: 'https://github.com/josephdadams/TallyArbiter/releases/tag/v3.5.0',
			checking: false,
			lastCheckedAt: '2026-01-01T00:00:00.000Z',
		})
		fixture.detectChanges()

		expect(text()).toContain('3.5.0')
		expect(fixture.nativeElement.querySelector('a[href*="releases/tag/v3.5.0"]')).toBeTruthy()
	})

	// an install that cannot reach GitHub is a normal state for a locked-down
	// facility, and saying nothing at all would read as "you are up to date"
	it('reports a failed check rather than implying the server is current', () => {
		socketService.updateStatus.set({
			enabled: true,
			currentVersion: '3.4.0',
			updateAvailable: false,
			checking: false,
			lastCheckedAt: '2026-01-01T00:00:00.000Z',
			error: 'getaddrinfo ENOTFOUND api.github.com',
		})
		fixture.detectChanges()

		expect(text()).toContain('Could not check for updates')
		expect(text()).not.toContain('running the latest release')
	})

	it('says so when the check has been turned off', () => {
		socketService.updateStatus.set({
			enabled: false,
			currentVersion: '3.4.0',
			updateAvailable: false,
			checking: false,
		})
		fixture.detectChanges()

		expect(text()).toContain('turned off')
	})

	it('keeps the controls out of reach of a user who cannot change settings', () => {
		fixture.detectChanges()

		expect(fixture.nativeElement.querySelector('#chkUpdateCheckEnabled')).toBeNull()
	})

	it('offers the switch and a manual check to settings users', () => {
		authService.profile.set({ username: 'admin', roles: 'admin' })
		fixture.detectChanges()

		expect(fixture.nativeElement.querySelector('#chkUpdateCheckEnabled')).toBeTruthy()

		const button = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
			b.textContent?.includes('Check now'),
		) as HTMLButtonElement
		button.click()

		expect(socketService.lastEmit('check_for_updates')).toBeTruthy()
	})

	it('does not offer a manual check while one is already running', () => {
		authService.profile.set({ username: 'admin', roles: 'admin' })
		socketService.updateStatus.update((status: any) => ({ ...status, checking: true }))
		fixture.detectChanges()

		const button = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
			b.textContent?.includes('Checking'),
		) as HTMLButtonElement
		expect(button.disabled).toBeTrue()
	})
})
