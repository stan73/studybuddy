/**
 * Adresse des lokalen E2E-Servers — eine Quelle für Config, Server und Helfer.
 *
 * Standard ist HTTPS: Neon Auth setzt ein `__Secure-…; Secure`-Cookie, und
 * WebKit (Safari) verwirft Secure-Cookies über http — ein http-Testlauf würde in
 * WebKit also an der Testumgebung scheitern, nicht an der App. E2E_HTTPS=0
 * schaltet auf http zurück (dann nur Chromium aussagekräftig).
 * Der Origin muss in den Trusted Origins von Neon Auth des Dev-Branches stehen.
 */
export const PORT = Number(process.env.E2E_PORT || 8888);
export const HOST = process.env.E2E_HOST || '127.0.0.1';
export const HTTPS = process.env.E2E_HTTPS !== '0';
export const ORIGIN = `${HTTPS ? 'https' : 'http'}://${HOST}:${PORT}`;

// Selbstsigniertes Test-Zertifikat: Node-fetch der Helfer (Health, link-profile)
// darf es annehmen. Gilt nur im Testprozess.
if (HTTPS) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
