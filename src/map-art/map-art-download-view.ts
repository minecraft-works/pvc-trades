/**
 * Saving the Map Art viewer's canvas as a PNG at the game's native pixels.
 * Lazy, with the viewer.
 *
 * @module map-art/map-art-download-view
 */

import { showToast } from '../rendering/toast.js';
import { downloadFilename } from './map-art-download.js';
import type { GalleryPicture } from './map-art-index.js';

/** Delay before revoking a download's object URL so the browser can start saving it */
const REVOKE_DELAY_MS = 1000;

/**
 * Save the open picture's canvas as a PNG
 * @param dialog - The viewer
 * @param picture - The open picture, for the file name
 */
export function downloadPicture(dialog: Readonly<HTMLDialogElement>, picture: GalleryPicture): void {
    const canvas = dialog.querySelector<HTMLCanvasElement>('canvas.map-art-viewer-picture');
    if (!canvas || canvas.classList.contains('map-art-failed')) { return; }
    canvas.toBlob((blob) => {
        if (!blob) {
            showToast({ message: 'Couldn\u2019t save the picture.', tone: 'alert' });
            return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', downloadFilename(picture));
        document.body.append(link);
        link.click();
        link.remove();
        globalThis.setTimeout(() => { URL.revokeObjectURL(url); }, REVOKE_DELAY_MS);
    }, 'image/png');
}
