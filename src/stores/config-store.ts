/**
 * Configuration Store
 * 
 * Manages application configuration loaded from config.json.
 * Falls back to defaults on load failure.
 * 
 * @module stores/config-store
 */

import * as v from 'valibot';

import { type AppConfig, AppConfigSchema, DEFAULT_CONFIG } from '../types.js';

// ============================================================================
// Config Store
// ============================================================================

/**
 * Centralized store for application configuration.
 * 
 * Loads from config.json, validates with Valibot, falls back to defaults.
 * 
 * @example
 * ```typescript
 * await configStore.load();
 * const baseUrl = configStore.get().squaremap.baseUrl;
 * ```
 */
class ConfigStore {
    private config: AppConfig = DEFAULT_CONFIG;
    private loaded = false;
    private loadListeners: (() => void)[] = [];

    get(): AppConfig {
        return this.config;
    }

    isLoaded(): boolean {
        return this.loaded;
    }

    /**
     * Run a callback once the config is loaded (at once when it is), e.g. to show
     * what an optional URL enables without waiting for the shop data
     * @param listener - Called with the loaded config in place
     */
    onLoad(listener: () => void): void {
        if (this.loaded) {
            listener();
        } else {
            this.loadListeners.push(listener);
        }
    }

    async load(): Promise<AppConfig> {
        try {
            const response = await fetch('config.json');
            if (!response.ok) {
                console.warn('Failed to load config, using defaults');
                return this.config;
            }
            const data: unknown = await response.json();
            const parsed = v.safeParse(AppConfigSchema, data);
            if (parsed.success) {
                this.set(parsed.output);
                
                // Use local data.json when running on localhost
                if (globalThis.location.hostname === 'localhost') {
                    this.config = {
                        ...this.config,
                        dataUrl: `${globalThis.location.origin}${globalThis.location.pathname}data.json`
                    };
                    console.info('Running on localhost - using local data.json');
                }
            } else {
                console.warn('Invalid config format, using defaults:', parsed.issues);
            }
            this.markLoaded();
            return this.config;
        } catch (error) {
            console.warn('Error loading config, using defaults:', error);
            this.markLoaded();
            return this.config;
        }
    }

    /**
     * Use a config without fetching it, e.g. read from disk by a Node script or in tests
     * @param config - Config validated with `AppConfigSchema`
     */
    set(config: AppConfig): void {
        this.config = config;
        this.loaded = true;
    }

    private markLoaded(): void {
        this.loaded = true;
        const listeners = this.loadListeners;
        this.loadListeners = [];
        for (const listener of listeners) { listener(); }
    }
}

export const configStore = new ConfigStore();

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Get the current application configuration.
 * Returns default config if not yet loaded.
 * 
 * @returns The current AppConfig object
 * 
 * @example
 * const config = getConfig();
 * console.log(config.squaremap.baseUrl);
 */
export function getConfig(): AppConfig {
    return configStore.get();
}

/**
 * Load application configuration from config.json.
 * Falls back to default config on error.
 * 
 * @returns Promise resolving to the loaded AppConfig
 * 
 * @example
 * await loadConfig();
 * const config = getConfig();
 */
export async function loadConfig(): Promise<AppConfig> {
    return configStore.load();
}
