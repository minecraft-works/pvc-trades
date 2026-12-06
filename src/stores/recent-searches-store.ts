/**
 * Recent searches store: the last few searches made, newest first, kept in
 * localStorage so they are offered again on the next visit (see
 * search/recent-searches.ts for the rules).
 *
 * @module stores/recent-searches-store
 */

import * as v from 'valibot';

import { RECENT_SEARCHES, STORAGE_KEYS } from '../constants.js';
import { addRecentSearch, type RecentSearch, removeRecentSearch, type SearchState } from '../search/recent-searches.js';

const RecentSearchesSchema = v.array(v.object({ query: v.string(), at: v.number() }));

/** Holds the recent searches and tells listeners when they change */
export class RecentSearchesStore {
    private entries: readonly RecentSearch[] | undefined;
    private readonly listeners: (() => void)[] = [];

    /**
     * The recent searches, read from storage on first use
     * @returns Searches, newest first
     */
    get(): readonly RecentSearch[] {
        this.entries ??= this.load();
        return this.entries;
    }

    /**
     * Keep a search that was made
     * @param state - Its terms and scope; an empty search is ignored
     * @param now - Current time (ms)
     */
    record(state: SearchState, now = Date.now()): void {
        this.update(addRecentSearch(this.get(), state, now));
    }

    /**
     * Forget one search
     * @param query - Its query
     */
    forget(query: string): void {
        this.update(removeRecentSearch(this.get(), query));
    }

    /**
     * Register a callback for changes
     * @param callback - Called after every change
     */
    onChange(callback: () => void): void {
        this.listeners.push(callback);
    }

    private load(): readonly RecentSearch[] {
        try {
            const parsed = v.safeParse(RecentSearchesSchema, JSON.parse(localStorage.getItem(STORAGE_KEYS.RECENT_SEARCHES) ?? '[]'));
            return parsed.success ? parsed.output.slice(0, RECENT_SEARCHES.MAX_ENTRIES) : [];
        } catch {
            return [];
        }
    }

    private update(entries: readonly RecentSearch[]): void {
        if (entries === this.entries) { return; }
        this.entries = entries;
        try {
            localStorage.setItem(STORAGE_KEYS.RECENT_SEARCHES, JSON.stringify(entries));
        } catch {
            // Storage full or unavailable: kept for this visit only
        }
        for (const listener of this.listeners) { listener(); }
    }
}

/** The app's recent searches */
export const recentSearchesStore = new RecentSearchesStore();
