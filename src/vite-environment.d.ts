/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Overrides the players endpoint, see `npm run dev:players` */
    readonly VITE_PLAYERS_URL?: string;
}

/** Git short SHA of the build ('dev' on the dev server, 'unknown' without git), set in vite.config.ts */
declare const __BUILD_ID__: string;
