import { DatePipe } from '@angular/common';
import { afterRenderEffect, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { concatMap, delay, of } from 'rxjs';
import { ChatApi, Message } from './chat-api';

/** Pause before each piece of the answer (about one word), so that the user can see it being written. */
const TYPING_DELAY_MS = 40;

@Component({
  imports: [DatePipe],
  selector: 'app-chat',
  styleUrl: './chat.scss',
  templateUrl: './chat.html',
})
export class Chat {
  private readonly api = inject(ChatApi);
  private readonly history = viewChild.required<ElementRef<HTMLElement>>('history');

  protected readonly messages = signal<Message[]>([]);
  protected readonly loaded = signal(false);
  /** The message that is waiting for its AI answer. */
  protected readonly pending = signal('');
  /** The part of the AI answer that has arrived so far. */
  protected readonly answer = signal('');
  protected readonly error = signal('');

  constructor() {
    this.api.getHistory().subscribe({
      next: (history) => {
        // Keep anything sent while the history was still loading.
        this.messages.update((sent) => [
          ...history,
          ...sent.filter((message) => !history.some(({ id }) => id === message.id)),
        ]);
        this.loaded.set(true);
      },
      error: () => this.error.set('Could not load the history'),
    });

    // Keep the newest text in view, unless the user has scrolled up to read something.
    let previousHeight = 0;
    afterRenderEffect(() => {
      this.messages();
      const justSent = this.pending() && !this.answer();
      const element = this.history().nativeElement;
      const wasAtBottom = element.scrollTop + element.clientHeight >= previousHeight - 20;
      if (justSent || wasAtBottom) element.scrollTop = element.scrollHeight;
      previousHeight = element.scrollHeight;
    });
  }

  protected send(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || this.pending()) return;

    this.pending.set(text);
    this.error.set('');
    input.value = '';
    // Browsers slow down timers in background tabs, so there the answer is shown without a delay.
    const typed = this.api
      .send(text)
      .pipe(
        concatMap((event) =>
          document.hidden ? of(event) : of(event).pipe(delay(TYPING_DELAY_MS)),
        ),
      );
    typed.subscribe({
      next: (event) => {
        if (event.type === 'delta') {
          this.answer.update((answer) => answer + event.text);
        } else {
          this.messages.update((messages) => [...messages, ...event.messages]);
          this.finish();
        }
      },
      error: () => {
        this.error.set('Could not get an answer. Please try again.');
        this.finish();
        input.value = text;
      },
    });
  }

  private finish(): void {
    this.pending.set('');
    this.answer.set('');
  }
}
