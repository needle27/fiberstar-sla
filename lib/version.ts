import pkg from "../package.json";

/** Versi aplikasi dan versi URL ikon (cache-busting PWA). */
export const APP_VERSION = `v${pkg.version}`;
export const ICON_VERSION = pkg.version;
