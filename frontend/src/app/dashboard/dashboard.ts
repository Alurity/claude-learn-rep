import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { TaskStore } from '../tasks/task-store';

/** The main part of the page. Shows the created tasks. */
@Component({
  imports: [DatePipe],
  selector: 'app-dashboard',
  styleUrl: './dashboard.scss',
  templateUrl: './dashboard.html',
})
export class Dashboard {
  private readonly store = inject(TaskStore);

  protected readonly tasks = this.store.tasks;
  protected readonly status = this.store.status;

  constructor() {
    this.store.load();
  }
}
