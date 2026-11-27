// Les URL du Shell et celles des applications embarquées restent dans leurs espaces propres.
const MODULES = ['socle', 'tiers', 'contrats', 'factures', 'tresorerie', 'pwa'];

export function moduleFrameUrl(module: unknown, path: unknown, origin: string): string | null {
  if (typeof module !== 'string' || !MODULES.includes(module) || typeof path !== 'string') return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(normalized)) return null;
  try {
    let pathname = normalized.split(/[?#]/, 1)[0];
    for (let i = 0; i < 5; i++) {
      if (/[\\\x00-\x1f\x7f]/.test(pathname) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(pathname)) return null;
      const decoded = decodeURIComponent(pathname);
      if (decoded === pathname) break;
      pathname = decoded;
    }
    if (/%|^\/\/|^\/(?:module|modules|dashboard|connexion)(?:\/|$)/.test(pathname)) return null;
    const prefix = module === 'pwa' ? '/pwa' : `/modules/${module}`;
    const url = new URL(prefix + normalized, origin);
    if (url.origin !== origin || !url.pathname.startsWith(prefix + '/')) return null;
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}

export function shellReturnUrl(value: unknown, origin: string): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(value)) return '/dashboard';
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return '/dashboard';
    if (url.pathname === '/module') {
      return moduleFrameUrl(url.searchParams.get('module'), url.searchParams.get('path'), origin)
        ? url.pathname + url.search + url.hash : '/dashboard';
    }
    if (url.pathname === '/dashboard' || url.pathname === '/') return url.pathname + url.search + url.hash;
    const mounted = url.pathname.match(/^\/modules\/(socle|tiers|contrats|factures|tresorerie)(\/.*)$/);
    const root = url.pathname.split('/')[1];
    const owners: Record<string, string> = {
      factures: 'factures', salaires: 'factures', 'parametrage-salaires': 'factures', 'notes-frais': 'factures', 'dashboard-financier': 'factures',
      tiers: 'tiers', contacts: 'tiers', contrats: 'contrats', references: 'contrats', tresorerie: 'tresorerie',
      tenants: 'socle', contexte: 'socle', utilisateurs: 'socle', parametres: 'socle', compteurs: 'socle', roles: 'socle',
    };
    const module = mounted?.[1] ?? (root === 'pwa' ? 'pwa' : owners[root]);
    const path = (mounted?.[2] ?? (root === 'pwa' ? url.pathname.slice(4) || '/' : url.pathname)) + url.search + url.hash;
    if (!moduleFrameUrl(module, path, origin)) return '/dashboard';
    return '/module?' + new URLSearchParams({ module, path }).toString();
  } catch { return '/dashboard'; }
}

export function embeddedShellRecovery(current: string, frameSource: string | null, origin: string): { url: string; top: boolean } | null {
  try {
    if (!frameSource) return null;
    const frame = new URL(frameSource, origin);
    if (frame.origin !== origin) return null;
    const mounted = frame.pathname.match(/^\/modules\/(socle|tiers|contrats|factures|tresorerie)(\/.*)$/);
    const module = mounted?.[1] ?? (frame.pathname.startsWith('/pwa/') ? 'pwa' : null);
    const url = new URL(current, origin);
    if (!module || url.origin !== origin) return null;
    if (url.pathname === '/connexion' || url.pathname === '/module') {
      return { url: url.pathname === '/module' ? shellReturnUrl(url.pathname + url.search + url.hash, origin)
        : '/connexion?' + new URLSearchParams({ returnUrl: shellReturnUrl(url.searchParams.get('returnUrl') || frame.pathname + frame.search + frame.hash, origin) }), top: true };
    }
    const path = url.pathname === '/' || url.pathname === '/dashboard'
      ? (mounted?.[2] ?? frame.pathname.slice(4)) + frame.search + frame.hash
      : url.pathname + url.search + url.hash;
    const target = moduleFrameUrl(module, path, origin);
    return target ? { url: target, top: false } : { url: '/dashboard', top: true };
  } catch { return null; }
}
