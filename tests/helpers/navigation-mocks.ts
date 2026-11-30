/**
 * Re-exports the mocks the BDD steps import from here. New code imports from
 * the defining module instead (AGENTS.md: no re-export layers).
 * @module tests/helpers/navigation-mocks
 */

export type { DynamicDataMock } from './data-refresh-mocks.js';
export { createDynamicDataMock, setupDynamicDataMock, setupFastRefreshConfig } from './data-refresh-mocks.js';
export type { MultiPlayerMock, PlayerMock } from './player-mocks.js';
export { createMultiPlayerMock, createPlayerMock, setupMultiPlayerApiMock,setupPlayerApiMock } from './player-mocks.js';
export { setupColoredTileMocks, setupMultiWorldDataMock } from './tile-map-mocks.js';
