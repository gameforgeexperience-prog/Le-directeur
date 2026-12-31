# Le Directeur

**Le Directeur** est un jeu de soirée pour un nombre libre de joueurs. Un joueur reçoit secrètement le rôle de Directeur et orchestre les défis ; les autres tentent de le démasquer.

> **État du projet : MVP multijoueur en cours de validation.** Le dépôt contient maintenant le parcours de jeu et les fonctions Supabase (salon, rôles, pioche, manches, joker, devinette de l'auteur, vote et scores). Le fonctionnement réel à plusieurs téléphones reste à valider sur le projet Supabase et sur GitHub Pages.

## Démarrage rapide

1. Configure Supabase (voir [Configuration Supabase](#configuration-supabase)).
2. Applique toutes les migrations SQL dans l'ordre si elles ne sont pas déjà présentes.
3. Configure les variables GitHub Actions pour le déploiement.
4. Déploie l'application et teste d'abord avec plusieurs onglets, puis avec plusieurs téléphones.

## Règles de cette version

- Aucun minimum ni maximum de joueurs ; 3 ou 5 cartes par manche.
- Le rôle de Directeur est tiré secrètement à chaque manche ; les passages dans les cinq dernières manches réduisent sa probabilité sans exclure un joueur, donc les doublons sont possibles.
- Entre deux manches, le classement est animé pendant 7 secondes, puis une carte de rôle d’attente face cachée s’affiche ; quand tous les joueurs sont prêts ou que l’hôte lance la manche, la nouvelle carte de rôle apparaît et se retourne au toucher.
- L’hôte peut terminer manuellement la soirée entre deux manches ; le classement final s’affiche alors pour tout le groupe.
- La carte suivante attend la fin de la carte en cours et de sa fenêtre de devinette.
- Un seul vote correct suffit à démasquer le Directeur.
- Le joker permet de passer une carte qui vise le joueur.
- L'application actualise l'état via Broadcast et une vérification périodique ; les pages doivent rester ouvertes pendant la partie.

## Sommaire

- [Technologies](#technologies)
- [Lancer le projet en local](#lancer-le-projet-en-local)
- [Commandes disponibles](#commandes-disponibles)
- [Configuration Supabase](#configuration-supabase)
- [Déploiement sur GitHub Pages](#déploiement-sur-github-pages)
- [Tester une partie](#tester-une-partie)
- [Structure du dépôt](#structure-du-dépôt)
- [Sécurité et limites connues](#sécurité-et-limites-connues)

## Technologies

- **React 19** pour l'interface.
- **Vite 6** pour le serveur de développement et la compilation.
- **Tailwind CSS 4** pour les styles.
- **Supabase** : Auth anonyme, PostgreSQL, fonctions RPC et Broadcast.
- **GitHub Actions et GitHub Pages** pour la compilation et l'hébergement.

## Lancer le projet en local

### Prérequis

- Node.js 22.
- npm.

### Installation

~~~bash
git clone https://github.com/gameforgeexperience-prog/Le-directeur.git
cd Le-directeur
npm ci
~~~

Crée le fichier d'environnement local :

Sur macOS ou Linux :

~~~bash
cp .env.example .env.local
~~~

Sur Windows PowerShell :

~~~powershell
Copy-Item .env.example .env.local
~~~

Renseigne ensuite les valeurs Supabase dans `.env.local` (voir ci-dessous), puis lance :

~~~bash
npm run dev
~~~

Vite indique l'adresse locale à ouvrir, généralement http://localhost:5173.

## Commandes disponibles

| Commande | Description |
| --- | --- |
| `npm run dev` | Lance le serveur de développement Vite. |
| `npm run build` | Compile l'application dans `dist/`. |
| `npm run preview` | Sert localement la version compilée. |
| `npm test` | Lance les tests automatisés sans dépendance externe. |
| `npm run simulate -- --players 4 --rounds 2` | Lance une simulation automatique avec 4 joueurs et 2 manches. |

## Configuration Supabase

Le projet Supabase de développement est hébergé en Europe (Paris).

### 1. Activer la connexion anonyme

Dans le tableau de bord Supabase :

**Authentication → Sign In / Providers → Anonymous Sign-Ins**

Active les connexions anonymes. Le jeu crée une session anonyme pour chaque navigateur/téléphone ; aucun compte avec e-mail n'est demandé.

### 2. Appliquer les migrations SQL

Dans **SQL Editor**, exécute les fichiers dans cet ordre, uniquement s'ils ne sont pas déjà appliqués :

1. `supabase/migrations/20261230163853_initial_game_schema.sql`
2. `supabase/migrations/20261230220000_gameplay.sql`
3. `supabase/migrations/20261230233000_test_mode_no_player_limits.sql`
4. `supabase/migrations/20261231000000_director_live.sql`
5. `supabase/migrations/20261231130000_test_tools_latecomers.sql`
6. `supabase/migrations/20261231150000_player_recovery_codes.sql`
7. `supabase/migrations/20261231150000_weighted_random_director.sql`
8. `supabase/migrations/20261231160000_weighted_director_selection.sql`
9. `supabase/migrations/20261231170000_manual_end_game.sql`
10. `supabase/migrations/20261231180000_host_start_round.sql`
11. `supabase/migrations/20261231190000_enable_private_rls.sql`

La première crée les tables, les types et le stockage privé des rôles. La seconde ajoute les fonctions RPC utilisées par l'application et les colonnes du déroulement des manches.

Si les migrations sont déjà enregistrées dans **Database → Migrations**, ne les exécute pas une deuxième fois.

### 3. Configurer les variables locales

Les variables sont définies dans `.env.example` :

| Variable | Valeur |
| --- | --- |
| `VITE_SUPABASE_URL` | URL du projet Supabase. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clé publique publishable du projet. |

Pour ce projet, l'URL est :

~~~text
https://ghtchwlhmbrvhfcsigje.supabase.co
~~~

Récupère la clé publishable dans **Supabase → Project Settings → API Keys**. Place les deux valeurs dans `.env.local`.

Les variables préfixées par `VITE_` sont intégrées au code envoyé au navigateur : elles ne doivent contenir aucun secret. **Ne mets jamais une clé `service_role` ou une clé secrète dans le front-end, dans Git ou dans les variables Vite.**

### 4. Configurer les variables de déploiement GitHub

Dans le dépôt GitHub :

**Settings → Secrets and variables → Actions → Variables**

Ajoute ces deux variables de dépôt :

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Elles sont utilisées au moment de la compilation par GitHub Actions. La clé publishable est conçue pour être utilisée côté navigateur ; la sécurité repose notamment sur les fonctions RPC et les contrôles d'accès de la base.

## Déploiement sur GitHub Pages

Le workflow `.github/workflows/deploy-pages.yml` :

1. se déclenche lors d'un push sur `main` ou manuellement ;
2. installe les dépendances avec Node.js 22 ;
3. lance `npm run build` ;
4. publie le dossier `dist/` sur GitHub Pages.

Dans **Settings → Pages → Build and deployment**, règle **Source** sur **GitHub Actions**.

Adresse attendue :

https://gameforgeexperience-prog.github.io/Le-directeur/

Une modification dans une branche ou une Pull Request n'est pas publiée tant qu'elle n'a pas été fusionnée dans `main` et que le workflow n'a pas terminé avec succès.

## Tester une partie

Pour simuler plusieurs joueurs sur un même ordinateur, ouvre cinq onglets avec le même code de salon et un paramètre différent :

- `?p=1`
- `?p=2`
- `?p=3`
- `?p=4`
- `?p=5`

Chaque onglet utilise un espace de stockage de session distinct. Pour un vrai test, utilise ensuite plusieurs téléphones et navigateurs différents.

## Mode test

Ouvre le jeu avec `?test=1`, crée une partie, puis touche **Passer cette partie en test** (possible seulement avant la première manche). Un bandeau « PARTIE DE TEST » s'affiche chez tous. Le créateur peut alors :

- ajouter des joueurs fictifs et les faire jouer (prêt, cartes, devinette, vote) ;
- jouer à la place de n'importe quel joueur ;
- valider une carte, passer une attente, voir rôles et auteurs.

La base refuse ces actions dans une partie normale.

Migration à appliquer : `supabase/migrations/20261231130000_test_tools_latecomers.sql`.

## Tests de régression des cas limites

Le fichier `supabase/tests/gameplay_edge_cases.sql` regroupe des tests SQL transactionnels pour :
- vérifier qu'un joueur ne peut utiliser son joker qu'une seule fois par manche ;
- vérifier qu'une proposition de devinette d'auteur n'accepte qu'une réponse par joueur ;
- vérifier qu'un code de récupération permet de rattacher un joueur à une nouvelle session authentifiée.

Pour les exécuter, ouvre le SQL Editor du projet Supabase, colle le contenu du fichier et lance-le. Le script se termine par `ROLLBACK` : les données de test ne sont pas conservées. Les résultats apparaissent sous forme de messages `PASS` dans les notices SQL.

Les tests automatisés sans dépendance externe se lancent avec `npm test`. Ils couvrent les options du simulateur, la présence du lockfile, l’utilisation de `npm ci` dans les workflows, l’absence de configuration Supabase en dur et la documentation des migrations.

## Simulateur automatique

Le script `scripts/simulate-game.mjs` utilise les outils de test déjà protégés côté Supabase. Il crée un salon de test, ajoute des joueurs fictifs, fait démarrer les manches, vérifie que la pioche reste cachée aux innocents, envoie et termine les cartes, simule les votes, puis termine le salon.

Depuis la racine du projet, après avoir configuré `.env.local` :

~~~bash
npm run simulate -- --players 4 --rounds 2
~~~

Paramètres disponibles :
- `--players` : nombre total de joueurs, de 2 à 20 (défaut : 4).
- `--rounds` : nombre de manches, de 1 à 10 (défaut : 2).

Le script accepte `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY`, déjà utilisés par l'application. Il utilise une session anonyme et les fonctions de test réservées au créateur du salon. Il ne faut donc pas utiliser une clé `service_role`.

Une simulation réussie termine et ferme le salon créé. En cas d'échec, le salon de test est conservé et son code est affiché pour permettre une inspection dans l'application avec `?test=1`. Le script ne modifie pas les salons existants ni les parties réelles.

Exemples :

~~~bash
npm run simulate -- --players 6 --rounds 3
npm run simulate -- --players 8 --rounds 5
~~~

Le simulateur automatise le parcours serveur et les actions des bots. Il ne remplace pas encore un test visuel sur plusieurs téléphones (notifications, affichage, ergonomie et comportement du navigateur).



### Lancer le simulateur depuis GitHub (sans installation locale)

Le workflow **Simulation automatique du jeu** permet de lancer le script directement depuis GitHub Actions :

1. Ouvre l’onglet **Actions** du dépôt.
2. Sélectionne **Simulation automatique du jeu** dans la colonne de gauche.
3. Clique sur **Run workflow**, choisis le nombre de joueurs et de manches, puis confirme.
4. Ouvre l’exécution pour consulter les étapes et le résultat détaillé.

Le workflow utilise les variables de dépôt `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY`, déjà utilisées pour le déploiement. Si l’une manque, l’exécution s’arrête avec un message explicite. Aucune clé `service_role` n’est nécessaire.

## Structure du dépôt

~~~text
.
├── .github/
│   └── workflows/
│       ├── ci.yml
│       ├── deploy-pages.yml
│       └── simulate-game.yml
├── scripts/
│   ├── simulate-game.mjs
│   └── simulation-options.mjs
├── src/
│   ├── lib/
│   │   ├── sound.js
│   │   ├── supabase.js
│   │   └── useGame.js
│   ├── App.jsx
│   ├── main.jsx
│   └── styles.css
├── supabase/
│   ├── migrations/
│   └── tests/
│       └── gameplay_edge_cases.sql
├── tests/
│   ├── audit.test.mjs
│   └── simulation-options.test.mjs
├── .env.example
├── index.html
├── package.json
├── package-lock.json
└── vite.config.js
~~~

## Sécurité et limites connues

- Les huit tables du schéma `public` ont RLS activé et aucune politique directe : le navigateur doit passer par les fonctions RPC prévues.
- Les rôles secrets sont stockés dans `private.round_roles`, avec RLS activé et accès retiré à `anon` et `authenticated`.
- Les fonctions RPC exposées utilisent `SECURITY DEFINER` pour effectuer les opérations contrôlées côté base. Elles vérifient l'identité et l'appartenance au salon pour les actions de jeu.
- Les clés secrètes Supabase ne doivent jamais être exposées dans l'application.
- Le jeu doit encore être testé sur plusieurs vrais appareils : authentification anonyme, synchronisation, délais, rôles secrets et reprise après fermeture d'un onglet.
