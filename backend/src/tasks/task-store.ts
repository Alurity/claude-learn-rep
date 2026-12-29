import type { Task } from './task.ts';

export interface CreatedTask extends Task {
  id: number;
}

export type TaskStore = ReturnType<typeof createTaskStore>;

/** Keeps the created tasks. In memory only: they are lost when the server restarts. */
export function createTaskStore() {
  const tasks: CreatedTask[] = [];

  return {
    list: (): readonly CreatedTask[] => tasks,
    create(task: Task): CreatedTask {
      const created = { id: tasks.length + 1, ...task };
      tasks.push(created);
      return created;
    },
  };
}
