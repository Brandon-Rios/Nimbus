// Generated from src/recovery.ts by npm run build. Edit the TypeScript source.
// Keep the database and audit dependencies out of the recovery logic.
import { q } from './db.js';
import { record } from './trajectory.js';
import * as recovery from './recover-state.js';
export const recoverQueue = () => recovery.recoverQueue(q, record);
export const recoverTraces = (after) => recovery.recoverTraces(q, after);
