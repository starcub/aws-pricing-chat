/**
 * resetRouter — POST /api/reset
 *
 * Clears the in-memory session state by calling SessionStore.clear(),
 * then returns { ok: true } to the caller.
 *
 * Requirements: 8.4
 */

import { Router } from 'express';
import { sessionStore } from './SessionStore';

export const resetRouter = Router();

resetRouter.post('/', (_req, res) => {
  sessionStore.clear();
  res.json({ ok: true });
});
