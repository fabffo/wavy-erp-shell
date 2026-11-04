import { embeddedShellRecovery, moduleFrameUrl, shellReturnUrl } from './module-navigation';

const origin = 'https://erp.example.invalid';

describe('Frontière entre Shell et modules', () => {
  it.each(['tiers', 'contrats', 'factures', 'tresorerie', 'socle', 'pwa'])('conserve la route, les filtres et le fragment du module %s', module => {
    const path = '/liste?recherche=A%26B&dateFin=&role=X&role=Y#ligne';
    const prefix = module === 'pwa' ? '/pwa' : `/modules/${module}`;
    expect(moduleFrameUrl(module, path, origin)).toBe(prefix + path);
  });

  it.each(['/../dashboard', '/%2e%2e/module', '/%252e%252e/dashboard', '/a/../../module', '/dashboard', '/module?module=factures', '/modules/factures', '//example.invalid', '/\\dashboard', '/%2f%2fexample.invalid', '/connexion'])('ne charge jamais une route Shell dans une iframe : %s', path => {
    expect(moduleFrameUrl('factures', path, origin)).toBeNull();
  });

  it('refuse les modules inconnus et les messages mal formés', () => {
    expect(moduleFrameUrl('inconnu', '/tiers', origin)).toBeNull();
    expect(moduleFrameUrl('factures', {}, origin)).toBeNull();
  });

  it('répare un ancien lien absolu sans perdre dates, paramètres répétés et fragment', () => {
    const current = '/factures/achats?dateFin=&statut=X&statut=Y#ligne';
    expect(embeddedShellRecovery(origin + current, '/modules/factures/factures/achats/nouveau', origin))
      .toEqual({ top: false, url: '/modules/factures' + current });
  });

  it('restaure la route originale plutôt que réintégrer un dashboard dans le module', () => {
    expect(embeddedShellRecovery(origin + '/dashboard', '/modules/tiers/tiers?type=CLIENT', origin))
      .toEqual({ top: false, url: '/modules/tiers/tiers?type=CLIENT' });
  });

  it('fait sortir la connexion du module et conserve sa destination métier', () => {
    const result = embeddedShellRecovery(origin + '/connexion?returnUrl=%2Ffactures%2Fventes%3FdateFin%3D', '/modules/factures/factures/ventes', origin)!;
    expect(result.top).toBe(true);
    const connection = new URL(result.url, origin);
    const returned = new URL(connection.searchParams.get('returnUrl')!, origin);
    expect(returned.pathname).toBe('/module');
    expect(returned.searchParams.get('module')).toBe('factures');
    expect(returned.searchParams.get('path')).toBe('/factures/ventes?dateFin=');
  });

  it.each([
    ['/tiers?type=CLIENT', 'tiers'], ['/contrats/12?vue=details', 'contrats'],
    ['/factures/ventes?dateFin=', 'factures'], ['/factures/achats?fournisseurId=7', 'factures'],
    ['/tresorerie?vue=operations', 'tresorerie'], ['/pwa/notes-frais?statut=BROUILLON', 'pwa'],
  ])('restaure après expiration le module de %s', (path, module) => {
    const returned = new URL(shellReturnUrl(path, origin), origin);
    expect(returned.pathname).toBe('/module');
    expect(returned.searchParams.get('module')).toBe(module);
    expect(returned.searchParams.get('path')).toBe(path.startsWith('/pwa/') ? path.slice(4) : path);
  });

  it('garde une URL Shell complète et refuse les retours externes ou récursifs', () => {
    const path = '/module?module=factures&path=%2Ffactures%2Fventes%3FdateFin%3D&label=Ventes';
    expect(shellReturnUrl(path, origin)).toBe(path);
    expect(shellReturnUrl('//example.invalid', origin)).toBe('/dashboard');
    expect(shellReturnUrl('/module?module=factures&path=%2F..%2Fdashboard', origin)).toBe('/dashboard');
    expect(embeddedShellRecovery(origin + '/dashboard', 'https://example.invalid/', origin)).toBeNull();
  });
});
