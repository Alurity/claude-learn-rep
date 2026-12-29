import { DatePipe, JsonPipe } from '@angular/common';
import { afterRenderEffect, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { TaskStore } from '../tasks/task-store';
import { ChatApi, Message } from './chat-api';

@Component({
  imports: [DatePipe, JsonPipe],
  selector: 'app-chat',
  styleUrl: './chat.scss',
  templateUrl: './chat.html',
})
export class Chat {
  private readonly api = inject(ChatApi);
  private readonly taskStore = inject(TaskStore);
  private readonly history = viewChild.required<ElementRef<HTMLElement>>('history');

  protected readonly messages = signal<Message[]>([]);
  protected readonly loaded = signal(false);
  /** The message that is waiting for its AI answer. */
  protected readonly pending = signal('');
  /** The part of the AI answer that has arrived so far. */
  protected readonly answer = signal('');
  protected readonly stopping = signal(false);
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
    this.api.send(text).subscribe({
      next: (event) => {
        if (event.type === 'delta') {
          this.answer.update((answer) => answer + event.text);
        } else {
          this.messages.update((messages) => [...messages, ...event.messages]);
          for (const { task } of event.messages) if (task) this.taskStore.add(task);
          this.finish();
          // Stopped before the first word, so nothing was saved.
          if (!event.messages.length) input.value = text;
        }
      },
      error: () => {
        this.error.set('Could not get an answer. Please try again.');
        this.finish();
        input.value = text;
      },
    });
  }

  protected stop(input: HTMLInputElement): void {
    this.stopping.set(true);
    this.error.set('');
    // The Stop button is about to disappear, so keep the keyboard focus in the form.
    input.focus();
    this.api.stop().subscribe({
      error: () => {
        this.error.set('Could not stop the answer. Please try again.');
        this.stopping.set(false);
      },
    });
  }

  /** Turns the task that the AI found in a message into a created one. */
  protected makeTask(id: number): void {
    this.error.set('');
    this.api.makeTask(id).subscribe({
      next: (changed) => {
        this.messages.update((messages) =>
          messages.map((message) => (message.id === id ? changed : message)),
        );
        if (changed.task) this.taskStore.add(changed.task);
      },
      error: () => this.error.set('Could not create the task. Please try again.'),
    });
  }

  private finish(): void {
    this.pending.set('');
    this.answer.set('');
    this.stopping.set(false);
  }
}
