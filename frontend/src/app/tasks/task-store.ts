import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';

/** The JSON that the AI makes from a message. */
export interface Task {
  title: string;
  /** YYYY-MM-DD, or null when the message has no date. */
  dueDate: string | null;
  priority: 'low' | 'medium' | 'high';
}

export interface CreatedTask extends Task {
  id: number;
}

/** The created tasks, shared by all parts of the app. The backend keeps the saved list. */
@Injectable({ providedIn: 'root' })
export class TaskStore {
  private readonly http = inject(HttpClient);
  private readonly list = signal<CreatedTask[]>([]);

  readonly tasks = this.list.asReadonly();
  readonly status = signal<'loading' | 'loaded' | 'failed'>('loading');

  load(): void {
    this.http.get<CreatedTask[]>('/api/tasks').subscribe({
      next: (saved) => {
        // Keep anything created while the list was still loading.
        const added = this.list();
        this.list.set(saved);
        added.forEach((task) => this.add(task));
        this.status.set('loaded');
      },
      error: () => this.status.set('failed'),
    });
  }

  /** Adds a task that the backend has just created. */
  add(task: CreatedTask): void {
    this.list.update((tasks) =>
      tasks.some(({ id }) => id === task.id) ? tasks : [...tasks, task],
    );
  }
}
