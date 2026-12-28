import { Component, OnInit, ChangeDetectionStrategy, inject } from '@angular/core'
import { DatePipe } from '@angular/common'
import { FormsModule } from '@angular/forms'
import { SocketService } from 'src/app/_services/socket.service'
import { AuthService } from 'src/app/_services/auth.service'

@Component({
	selector: 'app-about',
	standalone: true,
	imports: [DatePipe, FormsModule],
	templateUrl: './about.component.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styleUrls: ['./about.component.scss'],
})
export class AboutComponent implements OnInit {
	public readonly socketService = inject(SocketService)
	//the update switch and the manual check are server settings, so they are only
	//offered to accounts that may change them
	public readonly authService = inject(AuthService)

	public currentYear = new Date().getFullYear()

	ngOnInit(): void {}
}
