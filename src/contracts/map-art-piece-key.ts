/**
 * The key of a larger map art picture (ADR-049, docs/map-art.md "Index"):
 * the SHA-256 of the text of its size and frames, the same for whoever sends
 * that layout. A contract (ADR-051), shared by the sync Worker and the
 * website's Arrange mode; apart from map-art-reports.ts so the page doesn't
 * carry the report schemas.
 *
 * @module contracts/map-art-piece-key
 */

/**
 * The text a piece is known by: its size and its frames in order. The SHA-256
 * of it (hex) is the piece's key
 * @param piece - Its size and frames
 * @param piece.width - Frames across
 * @param piece.height - Frames down
 * @param piece.cells - Its frames
 * @returns e.g. "2x1:ab…/0,-"
 */
export function mapArtPieceKeyText(piece: Readonly<{ width: number; height: number; cells: readonly (Readonly<{ hash: string; rotation: number }> | null | undefined)[] }>): string {
    const cells = piece.cells.map(cell => (cell ? `${cell.hash}/${String(cell.rotation)}` : '-'));
    return `${String(piece.width)}x${String(piece.height)}:${cells.join(',')}`;
}
