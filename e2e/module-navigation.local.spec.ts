import { readFileSync, existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { expect, Page, test } from '@playwright/test';

// Assets réellement servis sur MSI ; toutes les API métier sont interceptées.
const origin = 'https://recettelocal.wavyservices.fr';
test.use({ channel: 'chrome', baseURL: origin, serviceWorkers: 'block', trace: 'off', screenshot: 'off',
  launchOptions: { args: ['--host-resolver-rules=MAP recettelocal.wavyservices.fr 127.0.0.1'] } });
const id = 900001;
const profile = { authentifie: true, utilisateurId: id, email: 'navigation@example.invalid', nom: 'Navigation', prenom: 'Test',
  tenantId: id, tenantNom: 'Test', societeCouranteId: id, societeCouranteNom: 'Test', roles: ['ADMIN_TENANT', 'NOTE_DE_FRAIS'], permissions: [], societesAutorisees: [{ id, nom: 'Test' }] };
const tier = { id, raisonSociale: 'Tiers navigation', nom: 'Navigation', prenom: 'Test', natureTiers: 'PERSONNE_MORALE', typeTiers: 'ORGANISATION', roles: ['CLIENT', 'FOURNISSEUR_SERVICES'], actif: true, pays: 'FR', siren: '123456789', contacts: [], adresses: [] };
const supplier = { ...tier, id: id + 1, roles: ['FOURNISSEUR_SERVICES'] };
const bank = { id, nomCompte: 'Compte navigation', banque: 'Test', iban: 'FR7612345678901234567890123', bic: '', devise: 'EUR', soldeInitial: 0, soldeActuel: 0, actif: true };
const note = { id, libelle: 'Navigation', statut: 'BROUILLON', dateDepense: '2026-01-02', beneficiaireTiersId: id, salarieTiersId: id, typeBeneficiaire: 'SALARIE', montantHt: 100, montantTva: 20, montantTtc: 120, modePaiement: 'CARTE_PERSONNELLE', lignes: [] };
const line = { id, ordre: 1, libelle: 'Prestation', quantite: 1, unite: 'FORFAIT', prixUnitaireHt: 100, remisePourcentage: 0, remiseMontant: 0, tauxTva: 20, totalHt: 100, totalTva: 20, totalTtc: 120 };
const invoice = { id, numeroFacture: 'TEST-NAV', numeroFactureFournisseur: 'TEST-NAV', typeFacture: 'FACTURE_DOIT', typeFactureVente: 'FACTURE_DOIT', natureFacture: 'SERVICE', categorieOperation: 'PRESTATION_SERVICES', categorieAchat: 'FRAIS_GENERAUX', statutFacture: 'BROUILLON', statutFactureAchat: 'BROUILLON', tiersId: id, fournisseurNom: 'Tiers navigation', contratId: null, libelle: 'Navigation', dateFacture: '2026-01-02', dateEcheance: '2026-01-15', devise: 'EUR', regimeTva: 'TVA_STANDARD', optionTvaSurLesDebits: false, modePaiement: 'VIREMENT', montantDejaPaye: 0, totalHt: 100, totalTva: 20, totalTtc: 120, netAPayer: 120, resteAPayer: 120, lignes: [line] };
const contract = { id, numeroContrat: 'TEST-NAV', reference: 'TEST-NAV', libelle: 'Navigation', tiersContractantId: id, typeContrat: 'CLIENT', statutContrat: 'BROUILLON', dateDebut: '2026-01-01', lignes: [], references: [], affectations: [] };

async function apiMocks(page: Page) {
  const state = { authenticated: true, readsExpired: false, mutations: [] as string[] };
  await page.route('**/*', async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (path === '/pwa-integration.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: true, justificatifMaxBytes: 10485760 }) });
    // Le contrôle serveur d'accès PWA dépend d'une vraie session. Ici seuls les parcours
    // sont testés : mêmes assets que le conteneur MSI, session et API entièrement fictives.
    if (path.startsWith('/pwa/') && process.env['WAVY_NAVIGATION_PWA_ASSETS']) {
      const root = resolve(process.env['WAVY_NAVIGATION_PWA_ASSETS']!);
      let file = resolve(root, path.slice(5));
      if (!file.startsWith(root + '/') && !file.startsWith(root + '\\')) return route.abort();
      if (!existsSync(file) || !extname(file)) file = resolve(root, 'index.html');
      const type: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
      return route.fulfill({ status: 200, contentType: type[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
    }
    if (path.startsWith('/api/')) {
      const method = request.method();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) state.mutations.push(method + ' ' + path);
      if (path === '/api/auth/session' && method === 'POST') state.authenticated = true;
      if ((!state.authenticated || state.readsExpired) && method === 'GET') return route.fulfill({ status: 401, body: '' });
      let data: unknown = [];
      if (path === '/api/profil' || path === '/api/auth/session') data = profile;
      else if (path === '/api/tiers' || path === '/api/tiers/search') data = method === 'GET' ? [tier, supplier] : tier;
      else if (path === '/api/tiers/' + id) data = tier;
      else if (path === '/api/tiers/me') data = { tiersId: id, typeTiers: 'PERSONNE_PHYSIQUE', roles: ['SALARIE'], nom: 'Navigation', prenom: 'Test' };
      else if (path.endsWith('/referentiels/types')) data = ['ORGANISATION', 'PERSONNE_PHYSIQUE'];
      else if (path.endsWith('/referentiels/roles')) data = ['CLIENT', 'FOURNISSEUR_SERVICES', 'SALARIE'];
      else if (path === '/api/tresorerie/comptes-bancaires') data = method === 'GET' ? [bank] : bank;
      else if (path === '/api/tresorerie/comptes-bancaires/' + id) data = bank;
      else if (path === '/api/tresorerie/operations-bancaires') data = { content: [], totalElements: 0, totalPages: 0, number: 0, size: 25 };
      else if (path === '/api/factures/ventes/extraction-ia') data = { fichier: 'navigation.pdf', donnees: null, statutExtraction: 'ERREUR', erreurs: [], erreursBloquantes: [{ code: 'TEST', message: 'Simulation navigation' }], alertes: [] };
      else if (path === '/api/factures/achats/ia/extraction') data = { documentType: 'FACTURE_UNIQUE', nombreFactures: 0, factures: [], anomalies: [{ code: 'TEST', message: 'Simulation navigation', bloquante: true }] };
      else if (/\/factures\/(ventes|achats)(\/\d+)?$/.test(path)) data = method !== 'GET' || /\/\d+$/.test(path) ? invoice : [invoice];
      else if (path === '/api/contrats') data = method === 'GET' ? [contract] : contract;
      else if (path === '/api/contrats/' + id) data = contract;
      else if (/\/notes-frais\/\d+$/.test(path)) data = note;
      else if (path === '/api/notes-frais') data = method === 'GET' ? [] : note;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
    if (url.origin !== origin || !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.abort('blockedbyclient');
    return route.continue();
  });
  return state;
}

function moduleUrl(module: string, path: string) { return '/module?' + new URLSearchParams({ module, path, label: 'Navigation' }); }
async function singleShell(page: Page) {
  await expect(page.locator('.erp')).toBeVisible();
  let shells = 0;
  for (const frame of page.frames()) shells += await frame.locator('.erp').count();
  expect(shells).toBe(1);
}
async function openModule(page: Page, module: string, path: string) {
  await page.goto(moduleUrl(module, path));
  await expect(page.locator('iframe[title="Module Wavy"]')).toBeVisible();
  const frame = page.frameLocator('iframe[title="Module Wavy"]');
  await expect(frame.locator('app-root')).toBeVisible();
  await expect(frame.locator('h1').first()).toBeVisible();
  await expect(frame.locator('input[type=password]')).toHaveCount(0);
  await singleShell(page); return frame;
}

const modules = [
  ['tiers', '/tiers?type=CLIENT'], ['contrats', '/contrats'], ['factures', '/factures/ventes?dateDebut=2026-01-01&dateFin='],
  ['factures', '/factures/achats?dateFin='], ['tresorerie', '/tresorerie?vue=operations'],
  ['factures', '/notes-frais'], ['pwa', '/notes-frais'],
];
for (const [module, path] of modules) {
  test(`ouverture directe et actualisation : ${module} ${path}`, async ({ page }) => {
    const state = await apiMocks(page);
    await openModule(page, module, path);
    await page.reload();
    await expect(page.frameLocator('iframe').locator('h1').first()).toBeVisible();
    await singleShell(page);
    expect(state.mutations).toEqual([]);
  });
}

for (const kind of ['ventes', 'achats']) {
  const list = `/factures/${kind}?dateDebut=2026-01-01&dateFin=&statut=BROUILLON&recherche=A%26B`;
  for (const suffix of ['nouveau', `${id}/modifier`, `${id}`]) {
    test(`retour ${kind}/${suffix} conserve filtres et iframe`, async ({ page }) => {
      await apiMocks(page);
      const frame = await openModule(page, 'factures', `/factures/${kind}/${suffix}?` + new URLSearchParams({ returnUrl: list }));
      const link = frame.locator('a.link-secondary').first();
      await expect(link).toHaveAttribute('href', /^\/modules\/factures\/factures\//);
      await link.click();
      await expect(frame.locator('h1').first()).toBeVisible();
      await expect(page.locator('iframe')).toHaveAttribute('src', /\/modules\/factures\/factures\//);
      await singleShell(page);
      const iframe = page.frames().find(f => f !== page.mainFrame())!;
      await expect.poll(() => new URL(iframe.url()).pathname).toBe(`/modules/factures/factures/${kind}`);
      expect(new URL(iframe.url()).searchParams.get('dateFin')).toBe('');
      expect(new URL(iframe.url()).searchParams.get('recherche')).toBe('A&B');
    });
  }

  test(`annulation et historique ${kind} restent dans le module`, async ({ page }) => {
    const state = await apiMocks(page);
    await page.goto('/'); await singleShell(page);
    const frame = await openModule(page, 'factures', `/factures/${kind}/nouveau?` + new URLSearchParams({ returnUrl: list }));
    await frame.getByRole('button', { name: /Annuler/, exact: false }).last().click();
    await singleShell(page);
    expect(state.mutations).toEqual([]);
    await page.goBack(); await singleShell(page);
  });

  test(`création simulée ${kind} revient à la liste sans double Shell`, async ({ page }) => {
    const state = await apiMocks(page);
    const frame = await openModule(page, 'factures', `/factures/${kind}/nouveau?` + new URLSearchParams({ returnUrl: list }));
    if (kind === 'ventes') await frame.locator('[formcontrolname=tiersId]').selectOption({ index: 1 });
    else {
      await frame.locator('[formcontrolname=fournisseurId]').selectOption({ index: 1 });
      await frame.locator('[formcontrolname=numeroFactureFournisseur]').fill('TEST-NAV');
    }
    await frame.locator('[formcontrolname=libelle]').first().fill('Navigation');
    await frame.locator('[formarrayname=lignes] [formcontrolname=libelle]').first().fill('Prestation');
    await frame.locator('[formcontrolname=prixUnitaireHt]').first().fill('100');
    await frame.locator('button[type=submit]').last().click();
    await expect.poll(() => state.mutations.filter(s => s === `POST /api/factures/${kind}`).length).toBe(1);
    const child = page.frames().find(f => f !== page.mainFrame())!;
    await expect.poll(() => new URL(child.url()).pathname).toBe(`/modules/factures/factures/${kind}`);
    await singleShell(page);
  });

  test(`enregistrement simulé ${kind} ne charge pas le Shell dans le module`, async ({ page }) => {
    const state = await apiMocks(page);
    const frame = await openModule(page, 'factures', `/factures/${kind}/${id}/modifier?` + new URLSearchParams({ returnUrl: list }));
    await frame.locator('[formcontrolname=libelle]').first().fill('Navigation modifiée');
    await frame.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect.poll(() => state.mutations.filter(s => s.startsWith('PUT ')).length).toBe(1);
    await expect(frame.locator('h1').first()).toBeVisible(); await singleShell(page);
    const child = page.frames().find(f => f !== page.mainFrame())!;
    await expect.poll(() => new URL(child.url()).pathname).toBe(`/modules/factures/factures/${kind}`);
    expect(new URL(child.url()).searchParams.get('dateFin')).toBe('');
  });
}

test('répare une sortie absolue ancienne sans afficher de deuxième Shell', async ({ page }) => {
  await apiMocks(page);
  await openModule(page, 'factures', '/factures/ventes');
  const child = page.frames().find(f => f !== page.mainFrame())!;
  await child.goto(origin + '/factures/ventes?dateFin=&statut=BROUILLON');
  await expect.poll(() => page.frames().find(f => f !== page.mainFrame())?.url()).toContain('/modules/factures/factures/ventes');
  await singleShell(page);
});

for (const path of ['/../dashboard', '/module?module=factures&path=/dashboard', '/%252e%252e/dashboard', '//autre.invalid']) {
  test(`refuse la récursion iframe : ${path}`, async ({ page }) => {
    await apiMocks(page); await page.goto(moduleUrl('factures', path));
    await expect(page.locator('.erp')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0); await singleShell(page);
  });
}

for (const [module, path] of modules) {
  test(`session expirée : retour ${module} ${path} sans Shell imbriqué`, async ({ page }) => {
    const state = await apiMocks(page); state.authenticated = false;
    await page.goto(moduleUrl(module, path));
    await page.locator('input[type=email]').fill('navigation@example.invalid');
    await page.locator('input[type=password]').fill('test-only-not-a-secret');
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await singleShell(page);
    const prefix = module === 'pwa' ? '/pwa/' : `/modules/${module}/`;
    await expect(page.locator('iframe')).toHaveAttribute('src', new RegExp('^' + prefix));
    await expect(page.frameLocator('iframe').locator('h1').first()).toBeVisible();
    await singleShell(page);
  });
}

test('expiration en cours de navigation : seule la fenêtre supérieure se reconnecte', async ({ page }) => {
  const state = await apiMocks(page);
  await openModule(page, 'factures', '/factures/ventes?dateFin=&statut=BROUILLON');
  state.authenticated = false;
  const child = page.frames().find(f => f !== page.mainFrame())!;
  await child.evaluate(() => parent.postMessage({ type: 'WAVY_SESSION_CHANGED' }, location.origin));
  await expect(page.locator('input[type=email]')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.locator('input[type=email]').fill('navigation@example.invalid');
  await page.locator('input[type=password]').fill('test-only-not-a-secret');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await singleShell(page);
  await expect(page.locator('iframe')).toHaveAttribute('src', /dateFin=/);
});


for (const module of ['tiers', 'contrats']) {
  for (const edit of [false, true]) {
    test(`${module} : ${edit ? 'modification' : 'création'}, retour et sauvegarde simulée`, async ({ page }) => {
      const state = await apiMocks(page);
      const path = `/${module}/${edit ? id + '/modifier' : 'nouveau'}`;
      let frame = await openModule(page, module, path);
      await frame.getByRole('button', { name: 'Annuler', exact: true }).last().click(); await singleShell(page);
      frame = await openModule(page, module, path);
      const back = frame.getByRole('link', { name: 'Retour', exact: true }).first();
      if (await back.count()) { await back.click(); await singleShell(page); }
      frame = await openModule(page, module, path);
      if (module === 'tiers') {
        await frame.locator('[formcontrolname=typeTiers]').selectOption('ORGANISATION');
        await frame.locator('[formcontrolname=raisonSociale]').fill('Navigation');
        await frame.locator('#role-CLIENT').check();
      } else {
        await frame.locator('[formcontrolname=tiersContractantId]').selectOption({ index: 1 });
        await frame.locator('[formcontrolname=typeContrat]').selectOption('CLIENT');
        await frame.locator('[formcontrolname=libelle]').fill('Navigation');
        await frame.locator('[formcontrolname=dateDebut]').fill('2026-01-01');
      }
      await frame.locator('button[type=submit]').last().click();
      await expect.poll(() => state.mutations.filter(s => s.startsWith((edit ? 'PUT' : 'POST') + ' /api/' + module)).length).toBe(1);
      await singleShell(page);
      const child = page.frames().find(f => f !== page.mainFrame())!;
      await expect.poll(() => new URL(child.url()).pathname.endsWith('/modifier') || new URL(child.url()).pathname.endsWith('/nouveau')).toBe(false);
    });
  }
}

test('Trésorerie : création, annulation et modification simulées dans le même Shell', async ({ page }) => {
  const state = await apiMocks(page);
  const frame = await openModule(page, 'tresorerie', '/tresorerie?vue=comptes');
  await frame.getByRole('button', { name: 'Nouveau compte bancaire', exact: true }).click();
  await frame.getByRole('button', { name: 'Annuler', exact: true }).click(); await singleShell(page);
  await frame.getByRole('button', { name: 'Nouveau compte bancaire', exact: true }).click();
  await frame.locator('[formcontrolname=nomCompte]').fill('Navigation');
  await frame.locator('[formcontrolname=banque]').fill('Test');
  await frame.locator('[formcontrolname=iban]').fill(bank.iban);
  await frame.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect.poll(() => state.mutations.includes('POST /api/tresorerie/comptes-bancaires')).toBe(true);
  await frame.getByRole('button', { name: 'Modifier', exact: true }).first().click();
  await frame.locator('[formcontrolname=nomCompte]').fill('Navigation modifiée');
  await frame.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect.poll(() => state.mutations.includes(`PUT /api/tresorerie/comptes-bancaires/${id}`)).toBe(true);
  await singleShell(page);
});

for (const edit of [false, true]) {
  test(`PWA : ${edit ? 'modification' : 'création'}, retour et sauvegarde simulée`, async ({ page }) => {
    const state = await apiMocks(page);
    const path = `/notes-frais/${edit ? id + '/modifier' : 'nouveau'}`;
    let frame = await openModule(page, 'pwa', path);
    await frame.getByRole('link', { name: 'Retour', exact: true }).click(); await singleShell(page);
    frame = await openModule(page, 'pwa', path);
    await frame.locator('input[name=libelle]').fill('Navigation');
    await frame.locator('input[name=dateDepense]').fill('2026-01-02');
    await frame.locator('input[name=montantTtc]').fill('120');
    await frame.getByRole('button', { name: edit ? 'Enregistrer la note de frais' : 'Créer note de frais', exact: true }).click();
    await expect.poll(() => state.mutations.some(s => s.startsWith((edit ? 'PUT' : 'POST') + ' /api/notes-frais'))).toBe(true);
    await expect.poll(() => page.frames().find(f => f !== page.mainFrame())?.url().endsWith('/pwa/notes-frais')).toBe(true);
    await singleShell(page);
  });
}

test('navigation croisée légitime entre modules sans iframe de Shell', async ({ page }) => {
  await apiMocks(page); await openModule(page, 'tiers', '/tiers');
  const child = page.frames().find(f => f !== page.mainFrame())!;
  await child.evaluate(() => parent.postMessage({ type: 'WAVY_NAVIGATE', module: 'contrats', path: '/contrats?statut=ACTIF', label: 'Contrats' }, location.origin));
  await expect(page.locator('iframe')).toHaveAttribute('src', '/modules/contrats/contrats?statut=ACTIF');
  await expect(page.frameLocator('iframe').locator('h1').first()).toBeVisible(); await singleShell(page);
});


for (const kind of ['ventes', 'achats']) {
  test(`sortie extraction simulée ${kind} par le lien de retour`, async ({ page }) => {
    const state = await apiMocks(page);
    const frame = await openModule(page, 'factures', `/factures/${kind}?dateDebut=2026-01-01&dateFin=&recherche=Navigation`);
    await frame.getByRole('button', { name: 'Extraire par IA', exact: true }).click();
    await frame.locator('input[type=file]').setInputFiles({ name: 'navigation.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture navigation only') });
    await frame.getByRole('button', { name: 'Lancer extraction', exact: true }).click();
    await expect.poll(() => state.mutations.some(s => s.includes(kind === 'ventes' ? '/extraction-ia' : '/ia/extraction'))).toBe(true);
    await frame.getByRole('button', { name: 'Ignorer', exact: true }).first().click();
    const back = frame.getByRole('link', { name: kind === 'ventes' ? 'Retour aux factures de vente' : "Retour aux factures d'achat", exact: true });
    await expect(back).toBeVisible();
    expect(new URL((await back.getAttribute('href'))!, origin).pathname).toBe(`/modules/factures/factures/${kind}`);
    await back.click(); await singleShell(page);
    const child = page.frames().find(f => f !== page.mainFrame())!;
    await expect.poll(() => new URL(child.url()).searchParams.get('dateFin')).toBe('');
    expect(new URL(child.url()).searchParams.get('recherche')).toBe('Navigation');
    await expect.poll(() => page.frames().find(f => f !== page.mainFrame())?.url().includes('/modules/factures/factures/' + kind)).toBe(true);
  });
}
