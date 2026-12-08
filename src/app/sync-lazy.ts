/**
 * The lazy chunk of device sync (ADR-045, ADR-021): the service and its
 * dialog, loaded together by app/sync-setup.ts.
 *
 * @module app/sync-lazy
 */

export { openSyncDialog } from '../sync/sync-dialog.js';
export { getSyncService } from '../sync/sync-service.js';
