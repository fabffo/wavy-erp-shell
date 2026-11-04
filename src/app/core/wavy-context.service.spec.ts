import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { WavyContextService } from './wavy-context.service';

describe('WavyContextService', () => {
  let service: WavyContextService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(WavyContextService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('partage le profil et le changement de société avec le module Factures', () => {
    service.login('admin@wavy.fr', '').subscribe();
    const login = http.expectOne('/api/auth/session');
    expect(login.request.withCredentials).toBe(true);
    login.flush({ email: 'admin@wavy.fr', roles: ['ADMIN_TENANT'] });
    http.expectOne('/api/profil').flush({
      utilisateurId: 7,
      email: 'admin@wavy.fr',
      nom: 'Admin Wavy',
      roles: ['ADMIN_TENANT'],
      permissions: ['FACTURES_LECTURE'],
      tenantId: 2,
      tenantNom: 'Wavy',
      societeCouranteId: 10,
      societesAutorisees: [{ id: 10, nom: 'Wavy Services' }, { id: 11, nom: 'Wavy Conseil' }],
    });

    expect(JSON.parse(localStorage.getItem('wavy.factures.profil') ?? '{}')).toMatchObject({
      utilisateurId: 7,
      societeCouranteId: 10,
      societeCouranteNom: 'Wavy Services',
    });

    service.selectCompany(11);
    const companyRequest = http.expectOne('/api/auth/session/societe');
    expect(companyRequest.request.withCredentials).toBe(true);
    companyRequest.flush({
      utilisateurId: 7,
      email: 'admin@wavy.fr',
      nom: 'Admin Wavy',
      roles: ['ADMIN_TENANT'],
      permissions: ['FACTURES_LECTURE'],
      tenantId: 2,
      tenantNom: 'Wavy',
      societeCouranteId: 11,
      societeCouranteNom: 'Wavy Conseil',
      societesAutorisees: [{ id: 10, nom: 'Wavy Services' }, { id: 11, nom: 'Wavy Conseil' }],
    });
    expect(JSON.parse(localStorage.getItem('wavy.factures.profil') ?? '{}')).toMatchObject({
      societeCouranteId: 11,
      societeCouranteNom: 'Wavy Conseil',
    });
  });

  it('supprime le profil partagé à la déconnexion', () => {
    localStorage.setItem('wavy.factures.profil', '{}');
    service.logout();
    const logout = http.expectOne('/api/auth/session');
    expect(logout.request.method).toBe('DELETE');
    expect(logout.request.withCredentials).toBe(true);
    logout.flush(null);
    expect(localStorage.getItem('wavy.factures.profil')).toBeNull();
  });

  it('limite un comptable aux modules Factures et Trésorerie', () => {
    service.update({ roles: ['COMPTABLE'] });
    expect(service.canAccessModule('factures')).toBe(true);
    expect(service.canAccessModule('tresorerie')).toBe(true);
    expect(service.canAccessModule('tiers')).toBe(false);
    expect(service.canAccessModule('socle')).toBe(false);
  });

  it('ne considère pas le contexte local comme une session authentifiée', () => {
    service.update({ utilisateurId: 7, tenantId: 2, societeInterneId: 10 });

    expect(service.authenticated()).toBe(false);
  });

  it('autorise la consultation métier mais pas l’administration en lecture seule', () => {
    service.update({ roles: ['LECTURE_SEULE'], readOnly: true });
    expect(service.canAccessModule('tiers')).toBe(true);
    expect(service.canAccessModule('contrats')).toBe(true);
    expect(service.canAccessModule('socle')).toBe(false);
    expect(service.value().readOnly).toBe(true);
  });

  it('autorise un utilisateur actif par son tenant et sa société sans rôle ERP dédié', () => {
    service.login('gestionnaire@wavy.fr', '').subscribe();
    const login = http.expectOne('/api/auth/session');
    expect(login.request.withCredentials).toBe(true);
    login.flush({ email: 'gestionnaire@wavy.fr', roles: ['GESTIONNAIRE'] });
    http.expectOne('/api/profil').flush({
      utilisateurId: 21,
      email: 'gestionnaire@wavy.fr',
      prenom: 'Marie',
      nom: 'Martin',
      tenantId: 3,
      tenantNom: 'Tenant Démo',
      societeCouranteId: 31,
      societesAutorisees: [{ id: 31, nom: 'Société Démo' }],
      roles: ['GESTIONNAIRE'],
    });

    expect(service.authenticated()).toBe(true);
    expect(service.value()).toMatchObject({ nom: 'Marie Martin', tenantId: 3, societeNom: 'Société Démo' });
  });

  it('refuse un utilisateur qui ne possède aucune société autorisée', () => {
    service.login('sans-societe@wavy.fr', '').subscribe({ error: () => undefined });
    const login = http.expectOne('/api/auth/session');
    expect(login.request.withCredentials).toBe(true);
    login.flush({ email: 'sans-societe@wavy.fr', roles: ['GESTIONNAIRE'] });
    http.expectOne('/api/profil').flush({
      utilisateurId: 22,
      email: 'sans-societe@wavy.fr',
      tenantId: 3,
      roles: ['GESTIONNAIRE'],
      societesAutorisees: [],
    });

    expect(service.authenticated()).toBe(false);
    expect(service.authError()).toContain('Aucune société');
    expect(sessionStorage.getItem('wavy.erp.session.v1')).toBeNull();
  });

  it('refuse un utilisateur sans tenant', () => {
    service.login('sans-tenant@wavy.fr', '').subscribe({ error: () => undefined });
    const login = http.expectOne('/api/auth/session');
    expect(login.request.withCredentials).toBe(true);
    login.flush({ email: 'sans-tenant@wavy.fr', roles: ['GESTIONNAIRE'] });
    http.expectOne('/api/profil').flush({
      utilisateurId: 23,
      email: 'sans-tenant@wavy.fr',
      societesAutorisees: [{ id: 31, nom: 'Société Démo' }],
      roles: ['GESTIONNAIRE'],
    });

    expect(service.authenticated()).toBe(false);
    expect(service.authError()).toContain('rattaché à un tenant');
  });
});

describe('Messages de navigation du module actif', () => {
  it('ignore les fenêtres étrangères et accepte seulement l’iframe de module', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(WavyContextService);
    const frame = document.createElement('iframe'); frame.title = 'Module Wavy'; document.body.append(frame);
    const listener = vi.fn(); window.addEventListener('wavy:navigate', listener);
    const data = { type: 'WAVY_NAVIGATE', module: 'factures', path: '/factures/ventes' };
    try {
      service.receive(new MessageEvent('message', { origin: location.origin, source: window, data }));
      service.receive(new MessageEvent('message', { origin: 'https://autre.invalid', source: frame.contentWindow!, data }));
      expect(listener).not.toHaveBeenCalled();
      service.receive(new MessageEvent('message', { origin: location.origin, source: frame.contentWindow!, data }));
      expect(listener).toHaveBeenCalledOnce();
    } finally { window.removeEventListener('wavy:navigate', listener); frame.remove(); }
  });
});
