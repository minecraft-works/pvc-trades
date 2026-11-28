/**
 * Which trade rows are selected, with the list-style rules: toggle one row
 * (Ctrl/Cmd+click), extend from an anchor (Shift+click), select all.
 *
 * Pure state keyed by trade key; the renderer shows it and the context menu
 * copies it.
 *
 * @module rendering/trade-selection
 */

/** Selected trade keys and the anchor that ranges extend from */
export class TradeSelection {
    private selected = new Set<string>();
    private anchor: string | undefined;

    /**
     * Number of selected trades.
     * @returns The count
     */
    get size(): number {
        return this.selected.size;
    }

    /**
     * Whether a trade is selected.
     * @param key - Trade key
     * @returns True if selected
     */
    has(key: string): boolean {
        return this.selected.has(key);
    }

    /**
     * Select or deselect one trade and make it the anchor for the next range.
     * @param key - Trade key
     */
    toggle(key: string): void {
        if (!this.selected.delete(key)) { this.selected.add(key); }
        this.anchor = key;
    }

    /**
     * Select every trade between the anchor and `to`, replacing the selection.
     * The anchor stays, so the range can grow and shrink.
     * @param orderedKeys - All trade keys in display order
     * @param to - Trade key the range ends at
     * @param from - Where the range starts when there is no anchor yet
     */
    selectRange(orderedKeys: readonly string[], to: string, from: string = to): void {
        const end = orderedKeys.indexOf(to);
        if (end === -1) { return; }
        let start = orderedKeys.indexOf(this.anchor ?? from);
        if (start === -1) { start = end; }
        this.anchor = orderedKeys[start];
        this.selected = new Set(orderedKeys.slice(Math.min(start, end), Math.max(start, end) + 1));
    }

    /**
     * Select every trade.
     * @param orderedKeys - All trade keys
     */
    selectAll(orderedKeys: readonly string[]): void {
        this.selected = new Set(orderedKeys);
    }

    /**
     * Drop selected trades that are no longer listed.
     * @param keys - Trade keys that still exist
     */
    retain(keys: ReadonlySet<string>): void {
        this.selected = new Set([...this.selected].filter(key => keys.has(key)));
        if (this.anchor !== undefined && !keys.has(this.anchor)) { this.anchor = undefined; }
    }

    /** Deselect everything */
    clear(): void {
        this.selected.clear();
        this.anchor = undefined;
    }
}
