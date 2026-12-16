/**
 * Pure route helpers separating the default strictly read-only public dashboard (/)
 * from the local-only Reporter Mode (/admin).
 */

export function isReporterAdminRoute(pathname: string, hash: string = ''): boolean {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    return true;
  }

  const cleanHash = (hash || '').replace(/^#/, '').replace(/\/+$/, '');
  if (cleanHash === '/admin' || cleanHash.startsWith('/admin/')) {
    return true;
  }

  return false;
}

export function getPublicPath(): string {
  return '/';
}
