import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { Chat } from './chat/chat';

@Component({
  imports: [Chat, RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly backendStatus = toSignal(
    inject(HttpClient)
      .get<{ status: string }>('/api/health')
      .pipe(
        map((res) => res.status),
        catchError(() => of('unavailable')),
      ),
    { initialValue: 'checking…' },
  );
}
