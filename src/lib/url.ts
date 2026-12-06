/**
 * Prefix a root-relative path with the site's base path.
 * On hersomdesign.com the base is "/", on the GitHub Pages preview it is
 * "/hersomdesign.com", so every internal link and public asset goes through here.
 */
const BASE = import.meta.env.BASE_URL.replace(/\/+$/, '');

export function url(path: string): string {
  if (!path.startsWith('/')) return path;
  return path === '/' ? `${BASE}/` : `${BASE}${path}`;
}
