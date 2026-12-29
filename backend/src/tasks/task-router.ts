import { Router } from 'express';
import type { TaskStore } from './task-store.ts';

export function createTaskRouter(store: TaskStore) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(store.list());
  });

  return router;
}
