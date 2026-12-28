/**
 * Player API mocks for BDD navigation scenarios.
 * Provides controllable player state for testing map markers and navigation.
 * @module tests/helpers/player-mocks
 */

import type { Page, Route } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN, PLAYERS_STREAM_ROUTE_PATTERN } from './endpoints.js';

export interface PlayerState {
    uuid: string;
    name: string;
    foreign: boolean;
    position: {
        x: number;
        y: number;
        z: number;
    };
    rotation?: {
        pitch: number;
        yaw: number;
        roll: number;
    };
    world?: string;
}

export interface PlayerMock {
    /** Current player state */
    state: PlayerState;
    /** Update player position/world */
    setPosition: (x: number, z: number, world?: string, y?: number) => void;
    /** Move player to nether */
    moveToNether: (x?: number, z?: number, y?: number) => void;
    /** Move player to overworld */
    moveToOverworld: (x?: number, z?: number, y?: number) => void;
}

/**
 * Creates a controllable player mock
 * @param initialWorld
 */
export function createPlayerMock(initialWorld = 'World'): PlayerMock {
    const state: PlayerState = {
        uuid: 'test-uuid-1234',
        name: 'TestPlayer',
        foreign: initialWorld === 'World_nether' || initialWorld.toLowerCase().includes('nether'),
        position: {
            x: 0,
            y: 64,
            z: 0
        },
        rotation: {
            pitch: 0,
            yaw: 0,
            roll: 0
        },
        world: initialWorld
    };

    return {
        state,
        setPosition(x: number, z: number, world?: string, y?: number) {
            state.position.x = x;
            state.position.z = z;
            if (y !== undefined) { state.position.y = y; }
            if (world) {
                state.world = world;
                state.foreign = world === 'World_nether' || world.toLowerCase().includes('nether');
            }
        },
        moveToNether(x = -100, z = -12, y?: number) {
            state.position.x = x;
            state.position.z = z;
            if (y !== undefined) { state.position.y = y; }
            state.world = 'World_nether';
            state.foreign = true;
        },
        moveToOverworld(x = 0, z = 0, y?: number) {
            state.position.x = x;
            state.position.z = z;
            if (y !== undefined) { state.position.y = y; }
            state.world = 'World';
            state.foreign = false;
        }
    };
}

/**
 * Multi-player mock for testing multiple players on map
 */
export interface MultiPlayerMock {
    /** All player states */
    players: PlayerState[];
    /** Add a player */
    addPlayer: (name: string, x: number, z: number, world: string, yaw?: number) => void;
    /** Clear all players */
    clear: () => void;
    /** Get player by name */
    getPlayer: (name: string) => PlayerState | undefined;
}

/**
 * Creates a multi-player mock for testing player markers
 */
export function createMultiPlayerMock(): MultiPlayerMock {
    const players: PlayerState[] = [];
    let nextId = 1;

    return {
        players,
        addPlayer(name: string, x: number, z: number, world: string, yaw = 0) {
            const isNether = world === 'World_nether' || world.toLowerCase().includes('nether');
            players.push({
                uuid: `test-uuid-${nextId++}`,
                name,
                foreign: isNether,
                position: { x, y: 64, z },
                rotation: { pitch: 0, yaw, roll: 0 }
            });
        },
        clear() {
            players.length = 0;
        },
        getPlayer(name: string) {
            return players.find(p => p.name === name);
        }
    };
}

/**
 * Sets up player API mock that returns the current player state
 * @param page
 * @param playerMock
 */
export async function setupPlayerApiMock(page: Page, playerMock: PlayerMock): Promise<void> {
    await page.route(PLAYERS_ROUTE_PATTERN, async (route: Route) => {
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                players: [playerMock.state]
            })
        });
    });
}

/**
 * Sets up player API mock that returns multiple players
 * @param page
 * @param multiPlayerMock
 */
export async function setupMultiPlayerApiMock(page: Page, multiPlayerMock: MultiPlayerMock): Promise<void> {
    await page.route(PLAYERS_ROUTE_PATTERN, async (route: Route) => {
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                players: multiPlayerMock.players
            })
        });
    });
}

/** Mocked Server-Sent Events stream of player positions (ADR-027) */
export interface PlayerStreamMock {
    /** Stream connections the page has opened so far */
    readonly connections: () => number;
    /** Answer the next stream connection (now or when it comes) with one `players` event per list */
    readonly send: (...frames: PlayerState[][]) => void;
}

/**
 * Serve the player stream: each connection waits for {@link PlayerStreamMock.send}, gets
 * its events, and ends; the browser reconnects after `retryMs`. Register after the
 * default stream mock (the last route wins).
 * @param page - Page
 * @param retryMs - Reconnect delay the stream asks for
 * @returns Stream controls
 */
export async function mockPlayerStream(page: Page, retryMs = 100): Promise<PlayerStreamMock> {
    let connections = 0;
    let nextId = 1;
    const ready: string[] = [];
    const waiting: ((body: string) => void)[] = [];
    await page.route(PLAYERS_STREAM_ROUTE_PATTERN, async (route: Route) => {
        connections++;
        const body = ready.shift() ?? await new Promise<string>(resolve => { waiting.push(resolve); });
        try {
            await route.fulfill({
                status: 200,
                headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
                body,
            });
        } catch {
            // The page closed the stream while it waited
        }
    });
    return {
        connections: () => connections,
        send(...frames) {
            const events = frames.map(players => `id: ${String(nextId++)}\nevent: players\ndata: `
                + `${JSON.stringify({ players, t: Date.now() })}\n\n`);
            const body = [`retry: ${String(retryMs)}\n\n`, ...events].join('');
            const answer = waiting.shift();
            if (answer) { answer(body); } else { ready.push(body); }
        },
    };
}