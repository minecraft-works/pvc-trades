/**
 * Deployed worker endpoints the app calls, centralised so tests mock them consistently.
 * @module tests/helpers/endpoints
 */

/**
 * Matches the live player positions endpoint, but not its `/stream`: the stream keeps its
 * default mock (404, see {@link PLAYERS_STREAM_ROUTE_PATTERN}) whatever a test registers here.
 */
export const PLAYERS_ROUTE_PATTERN = /pvc-players\.minecraft-works\.workers\.dev(?!\/stream)/;

/** Glob matching the live player positions stream (Server-Sent Events). */
export const PLAYERS_STREAM_ROUTE_PATTERN = '**/pvc-players.minecraft-works.workers.dev/stream**';

/** Glob matching the price history Worker (config `historyUrl`). */
export const HISTORY_ROUTE_PATTERN = '**/pvc-history.minecraft-works.workers.dev/**';

/** Glob matching the price history Worker's trends of all pairs (the arrows in the rows). */
export const HISTORY_TRENDS_ROUTE_PATTERN = '**/pvc-history.minecraft-works.workers.dev/trends';

/** Glob matching the price history Worker's trades that appeared in the last 24 hours (ADR-034). */
export const HISTORY_NEW_TRADES_ROUTE_PATTERN = '**/pvc-history.minecraft-works.workers.dev/new-trades';

/** Glob matching the history Worker's collectables the game mods saw (ADR-057 section 6). */
export const HISTORY_COLLECTABLES_ROUTE_PATTERN = '**/pvc-history.minecraft-works.workers.dev/collectables';

/** Matches the history Worker's map art: the index (`/map-art`), its pictures (`/map-art/<hash>`), their colour signatures (`/map-art/signatures`) and the groups made by hand (`/map-art/groups`, ADR-049). */
export const HISTORY_MAP_ART_ROUTE_PATTERN = /pvc-history\.minecraft-works\.workers\.dev\/map-art(?:\/(?:[0-9a-f]{64}|signatures|groups))?$/;

/** Glob matching the real-user monitoring Worker (config `telemetryUrl`). */
export const TELEMETRY_ROUTE_PATTERN = '**/pvc-telemetry.minecraft-works.workers.dev/**';

/** The device sync Worker (config `syncUrl`, ADR-045) */
export const SYNC_URL = 'https://pvc-sync.minecraft-works.workers.dev/';

/** Glob matching the sync Worker's HTTP endpoints. */
export const SYNC_ROUTE_PATTERN = '**/pvc-sync.minecraft-works.workers.dev/**';

/** Matches the sync Worker's WebSocket (`page.routeWebSocket`). */
export const SYNC_SOCKET_ROUTE_PATTERN = /pvc-sync\.minecraft-works\.workers\.dev\/ws/;

/** Matches the hosts the Collectables page fetches item textures from (ADR-057): Mojang's client jar and its copy file by file */
export const ITEM_TEXTURE_ROUTE_PATTERN = /(?:piston-data\.mojang\.com|assets\.mcasset\.cloud)\//;

/** Glob matching the shops data endpoint. */
export const SHOPS_ROUTE_PATTERN = '**/pvc-shops.minecraft-works.workers.dev/**';

/** Regex matching either the local data.json or the shops data endpoint. */
export const SHOPS_OR_DATA_ROUTE_REGEX = /(?:data\.json|pvc-shops\.minecraft-works\.workers\.dev)/;
