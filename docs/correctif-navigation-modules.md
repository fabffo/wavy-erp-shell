# Correction du Shell ERP imbriqué — validation MSI du 4 novembre 2026

Correctif validé sur MSI ; commits et publication des deux images autorisés par l’utilisateur. Aucun déploiement distant exécuté. Deux dépôts applicatifs concernés : `wavy-factures-front` et `wavy-erp-shell`. Aucun script DevOps modifié pour cette correction.

## Cause exacte reproduite

Des liens internes Factures (`Retour`, sorties d’extraction et liens `Voir`) utilisaient `href="/factures/..."`. Le slash initial ignore le `<base href="/modules/factures/">` de l’application embarquée. Le navigateur chargeait donc `/factures/...` à la racine de l’origine, dans l’iframe existante.

Cette URL appartient au serveur ERP Shell : son fallback SPA sert `index.html`, puis le routeur Shell redirige vers `/dashboard`. Le Shell ne distinguait pas ce chargement embarqué d’un chargement principal et affichait son en-tête, son menu et son dashboard dans l’iframe Factures.

Reproduction Chrome avant correction : ouverture du formulaire de vente avec un `returnUrl` contenant début/fin/statut, clic sur le lien Retour, **deux éléments `.erp` dans deux documents** ; le document enfant finit sur `/dashboard?dateDebut=2026-01-01&dateFin=&statut=BROUILLON`. Aucune facture créée pour reproduire le défaut.

Après correction, le même lien pointe vers `/modules/factures/factures/ventes?...`, les filtres restent présents et un seul document contient `.erp`.

## Modifications ciblées

### Factures Front

- Les pages création/modification/détail des achats et ventes utilisent `RouterLink` avec un `UrlTree` complet pour leurs retours.
- Les deux dialogues d’extraction utilisent `RouterLink` pour leurs liens internes. Les sorties vers la liste conservent les paramètres courants ; les liens vers une facture transmettent le `returnUrl` de la liste.
- `CrudListStateService.navigateToReturnUrl` utilise `Router.parseUrl` : paramètres répétés, URL imbriquées, dates vides et fragment ne sont plus découpés manuellement.
- Les liens PWA explicitement destinés à la fenêtre supérieure sont conservés. Aucun calcul, validation métier, DTO, service API ou comportement de création automatique n’est modifié.

Fichiers : `src/app/core/services/crud-list-state.service.ts`, les pages `facture-{create,edit,detail}.page.{ts,html}`, les pages `facture-achat-{create,edit,detail}.page.ts`, les composants `extraction-facture-{vente,achat}-dialog.component.{ts,html}` et leurs tests. Nouveau test `src/app/core/services/module-return-navigation.spec.ts`.

### ERP Shell

- `src/app/core/module-navigation.ts` distingue les URL ERP des espaces `/modules/<module>/` et `/pwa/`. Il refuse les routes Shell, modules inconnus, échappements par `..`, encodages successifs et URL externes dans les destinations d’iframe.
- `app.ts` applique cette règle avant chargement et synchronisation de route. Le retour après connexion reconstitue l’URL ERP du module avec ses paramètres métier.
- Si une ancienne URL absolue charge malgré tout le Shell dans une iframe, il ne démarre pas une seconde session/UI ERP : il rétablit la destination du module, ou remonte la connexion dans la fenêtre principale. `app.html` empêche le rendu du Shell dans ce contexte. La correction principale reste la navigation propriétaire, sans masquage CSS.
- `wavy-context.service.ts` accepte les messages de navigation uniquement de l’iframe de module réellement présente et de la même origine.
- Tests : `module-navigation.spec.ts`, `wavy-context.service.spec.ts` et `e2e/module-navigation.local.spec.ts`.

## Résultats

- **Factures Front : 182 tests unitaires réussis.**
- **ERP Shell : 51 tests unitaires réussis.**
- **42 scénarios Playwright dans Chrome Windows réussis** sur les assets corrigés de MSI.
- Builds production des deux fronts réussis ; contrôles `git diff --check` conformes.

| Périmètre Chrome | Parcours exercés |
|---|---|
| Tiers et Contrats | Ouverture directe via l’ERP, actualisation, création/modification et sauvegarde simulée, annulation, retour, reconnexion après session expirée |
| Factures de vente et d’achat | Même périmètre, détail, historique navigateur, conservation des dates/statut/recherche, sortie des dialogues d’extraction |
| Trésorerie | Vue opérations, vue comptes, création/annulation/modification/enregistrement simulés de compte bancaire, actualisation, session expirée |
| Notes de frais / PWA | Liste Notes du module Factures ; liste, création et modification dans la PWA avec sauvegardes simulées ; retour, actualisation, session expirée |
| Frontière Shell/modules | Ancien lien absolu réparé, destinations récursives refusées, navigation croisée entre modules, expiration en cours de navigation |

Les réponses API sont entièrement interceptées avec des identités et objets fictifs. Les POST/PUT/DELETE testent les formulaires et leurs redirections, sans atteindre les backends métier. L’extraction utilise un PDF fictif et une réponse IA simulée : aucun fournisseur IA appelé. Pour la PWA, les mêmes assets que ceux montés dans le conteneur MSI sont servis par la fixture ; son autorisation serveur est hors du périmètre de ce test de navigation. Aucun test d’enregistrement réel n’est revendiqué.

## Exécution locale et préservation

Les assets compilés corrigés sont réellement montés en lecture seule dans les deux services MSI, selon le mécanisme de cache frontal local existant. Les API et les bases ne sont pas recréées. Les autres fronts existants ont été démarrés pour les tests, sans reconstruction d’image. Les données, volumes de données, secrets et paramètres privés restent inchangés. Les anciens assets locaux sont conservés.

Aucune CSS ne masque un second menu. Aucun changement d’image, de digest ou de manifeste publié. Aucun accès VM, commit, push ou déploiement distant pendant cette intervention.

## Livraison après validation

Seulement deux images nécessitent une nouvelle construction/publication après accord : **wavy-factures-front** et **wavy-erp-shell**. Les onze autres images, dont toutes les API, ne doivent pas être reconstruites pour ce correctif. Les futurs digests seront vérifiés à la publication puis utilisés à l’identique sur RECETTE et PREPROD avec la procédure standard existante.

Limites : les écritures métier et l’authentification réelle ne sont pas requalifiées par ces fixtures. Une validation fonctionnelle réelle en RECETTE après installation autorisée restera distincte. Les builds signalent les avertissements de budget CSS/bundle existants ; ils réussissent et aucun ajustement de style ou de logique métier n’est inclus pour ces avertissements.
