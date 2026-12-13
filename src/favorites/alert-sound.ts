/**
 * The sound of an alert: two short beeps made with the Web Audio API, so
 * there is no audio file to download. Part of the alert chunks only
 * (ADR-021). Browsers only start audio after the visitor interacted with the
 * page, which they have by the time they turned an alert on.
 *
 * @module favorites/alert-sound
 */

const MS_PER_SECOND = 1000;
/** Pitches (Hz) of the two beeps; kept here, not in src/constants/thresholds.ts, which is in the initial bundle */
const TONES_HZ = [880, 1320];
/** Length of each beep (ms) */
const TONE_MS = 140;
/** Loudness of the beeps, 0 to 1 */
const VOLUME = 0.2;

let audio: AudioContext | undefined;

/** Play the alert sound; silent where audio is unavailable or not allowed yet */
export function playAlertSound(): void {
    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') { globalThis.__alertSounds = (globalThis.__alertSounds ?? 0) + 1; }
    try {
        audio ??= new AudioContext();
        const context = audio;
        context.resume().catch(() => { /* not allowed yet: stays silent */ });
        const toneSeconds = TONE_MS / MS_PER_SECOND;
        for (const [index, hertz] of TONES_HZ.entries()) {
            const start = context.currentTime + index * toneSeconds;
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.frequency.value = hertz;
            // Fade out, so the beep does not click
            gain.gain.setValueAtTime(VOLUME, start);
            gain.gain.linearRampToValueAtTime(0, start + toneSeconds);
            oscillator.connect(gain).connect(context.destination);
            oscillator.start(start);
            oscillator.stop(start + toneSeconds);
        }
    } catch {
        // No Web Audio: the toast and the notification still show
    }
}
