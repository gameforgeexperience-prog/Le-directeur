# Le Directeur

**Le Directeur** est un jeu de soirée conçu pour 5 à 8 joueurs. Un joueur reçoit secrètement le rôle de Directeur et orchestre les défis ; les autres jouent sans connaître son identité et tentent de le démasquer.

> **État du projet : prototype en construction.** L'application dispose actuellement d'un écran d'accueil. Les salons multijoueurs, les rôles, les défis en direct, les votes et les scores ne sont pas encore implémentés. La base Supabase contient un premier schéma, mais les accès de jeu restent volontairement fermés.

## Sommaire

- [Fonctionnement prévu](#fonctionnement-prévu)
- [Technologies](#technologies)
- [Lancer le projet en local](#lancer-le-projet-en-local)
- [Commandes disponibles](#commandes-disponibles)
- [Configuration Supabase](#configuration-supabase)
- [Déploiement sur GitHub Pages](#déploiement-sur-github-pages)
- [Structure du dépôt](#structure-du-dépôt)
- [Sécurité et état technique](#sécurité-et-état-technique)
- [Prochaines étapes](#prochaines-étapes)

## Fonctionnement prévu

- De 5 à 8 participants rejoignent une partie avec un pseudo.
- Au lancement d'une manche, un Directeur est désigné secrètement.
- Les joueurs peuvent proposer des éléments ; le Directeur choisit ceux qu'il programme.
- Le Directeur déclenche les défis, et le joueur visé indique lorsqu'il les a réalisés.
- Après les éléments, les joueurs tentent de deviner qui en était l'auteur, puis votent pour identifier le Directeur.
- Les points sont cumulés au fil des manches. Le rôle de Directeur tourne entre les participants.

Le jeu est prévu pour être utilisé sur le téléphone de chaque participant, avec un écran de référence posé sur la table pour afficher le défi en cours.

Ces règles décrivent la cible fonctionnelle ; elles ne signifient pas que ces fonctionnalités sont déjà disponibles dans le prototype.

## Technologies

- **React 19** pour l'interface.
- **Vite 6** pour le serveur de développement et la compilation.
- **Tailwind CSS 4** pour les styles.
- **Supabase** (client JavaScript) pour la future base PostgreSQL, l'authentification et la synchronisation temps réel.
- **GitHub Actions et GitHub Pages** pour la compilation et l'hébergement du site de test.

## Lancer le projet en local

### Prérequis

- Node.js 22 (version utilisée par le workflow de déploiement).
- npm.

### Installation

Clone le dépôt, puis place-toi dans son dossier :

~~~bash
git clone https://github.com/gameforgeexperience-prog/Le-directeur.git
cd Le-directeur
npm install
~~~

Crée ensuite le fichier local d'environnement à partir du modèle.

Sur macOS ou Linux :

~~~bash
cp .env.example .env.local
~~~

Sur Windows PowerShell :

~~~powershell
Copy-Item .env.example .env.local
~~~

Puis démarre le serveur :

~~~bash
npm run dev
~~~

Vite affiche dans le terminal l'adresse locale à ouvrir dans le navigateur (généralement http://localhost:5173).

Le projet peut afficher son aperçu sans configuration Supabase. Les fonctionnalités nécessitant le backend ne fonctionneront pas tant que celui-ci n'aura pas été configuré et développé.

## Commandes disponibles

| Commande | Description |
| --- | --- |
| npm run dev | Lance le serveur de développement Vite. |
| npm run build | Compile l'application pour la production dans dist/. |
| npm run preview | Sert localement le contenu compilé de dist/. |

Pour vérifier une compilation avant une proposition de modification :

~~~bash
npm run build
npm run preview
~~~

## Configuration Supabase

Le projet Supabase de développement est hébergé dans la région Europe (Paris).

Les variables utilisées par l'application sont définies dans .env.example :

| Variable | Rôle |
| --- | --- |
| VITE_SUPABASE_URL | URL du projet Supabase. |
| VITE_SUPABASE_PUBLISHABLE_KEY | Clé publique (publishable) utilisée par le navigateur. |

Renseigne ces valeurs dans ton fichier local .env.local. Les variables préfixées par VITE_ sont intégrées au code envoyé au navigateur : elles ne doivent donc contenir aucun secret.

**Ne place jamais une clé service_role, un mot de passe ou une autre clé privée dans le code front-end, dans .env.example ou dans Git.**

Le client Supabase est initialisé dans src/lib/supabase.js. Si les variables sont absentes, le client reste à null et l'interface peut tout de même afficher son aperçu.

## Déploiement sur GitHub Pages

Le workflow .github/workflows/deploy-pages.yml :

1. se déclenche lors d'un push sur main ou manuellement ;
2. installe les dépendances avec Node.js 22 ;
3. lance npm run build ;
4. publie le dossier dist/ sur GitHub Pages.

### Configuration nécessaire

Dans les paramètres du dépôt GitHub :

**Settings → Pages → Build and deployment → Source → GitHub Actions**

Adresse publique attendue :

https://gameforgeexperience-prog.github.io/Le-directeur/

Le déploiement automatique se déclenche après l'intégration d'un commit dans main. Pour vérifier son résultat, consulter l'onglet **Actions** du dépôt et attendre que le workflow soit terminé avec succès. Une modification enregistrée dans une branche ou une Pull Request n'est pas publiée sur le site tant qu'elle n'a pas été intégrée à main et déployée.

## Structure du dépôt

~~~text
.
├── .github/
│   └── workflows/
│       └── deploy-pages.yml
├── public/
├── src/
│   ├── lib/
│   │   └── supabase.js
│   ├── App.jsx
│   ├── main.jsx
│   └── styles.css
├── supabase/
│   └── migrations/
│       └── 20261230163853_initial_game_schema.sql
├── .env.example
├── index.html
├── package.json
└── vite.config.js
~~~

## Sécurité et état technique

La migration initiale crée les tables nécessaires aux salons, joueurs, manches, éléments, propositions, suppositions d'auteur, votes et événements de score.

- La sécurité au niveau des lignes (**RLS**) est activée sur les tables publiques.
- Aucune politique d'accès client n'est encore définie : les opérations de jeu ne sont donc pas ouvertes au navigateur.
- Les affectations secrètes du rôle de Directeur sont stockées dans le schéma privé private.round_roles, dont l'accès est révoqué pour les rôles clients.
- Les fonctions RPC sécurisées, les règles d'accès détaillées et les tests de sécurité restent à développer avant d'ouvrir le jeu multijoueur.
- Le flux d'authentification et la synchronisation temps réel côté application ne sont pas encore implémentés.

Ne désactive pas RLS pour contourner ces protections. Il faudra définir et tester les autorisations et les fonctions serveur avant de rendre les données accessibles aux joueurs.

## Prochaines étapes

1. Finaliser les réglages de déploiement GitHub Pages et vérifier une publication réussie.
2. Construire la création et le rejoindre de salon, avec gestion des joueurs et de leur état « prêt ».
3. Développer l'attribution secrète des rôles et les fonctions serveur associées.
4. Implémenter les propositions, la programmation et le déroulement des défis.
5. Ajouter les suppositions d'auteur, le vote final et le calcul des scores.
6. Tester les règles, les accès et l'expérience sur plusieurs téléphones en parallèle.
