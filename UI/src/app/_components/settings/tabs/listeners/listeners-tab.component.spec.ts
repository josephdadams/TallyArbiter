import { TestBed } from '@angular/core/testing'

import { SocketService } from 'src/app/_services/socket.service'
import { SocketServiceStub } from 'src/app/_testing/socket-service.stub'
import { ListenersTabComponent } from './listeners-tab.component'

describe('ListenersTabComponent', () => {
	it('shows the reassign animation setting and sends changes to the server', async () => {
		const socketService = new SocketServiceStub()
		await TestBed.configureTestingModule({
			imports: [ListenersTabComponent],
			providers: [{ provide: SocketService, useValue: socketService }],
		}).compileComponents()
		const fixture = TestBed.createComponent(ListenersTabComponent)
		fixture.detectChanges()
		await fixture.whenStable()

		const toggle: HTMLInputElement = fixture.nativeElement.querySelector('#chkReassignAnimationEnabled')
		expect(toggle.checked).toBeTrue()

		toggle.click()
		expect(socketService.lastEmit('reassign_animation_enabled')?.args).toEqual([false])
	})
})
