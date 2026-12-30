# Le Directeur

**Le Directeur** est un jeu de soirée conçu pour 5 à 8 joueurs. Un joueur reçoit secrètement le rôle de Directeur et orchestre les défis ; les autres jouent sans connaître son identité et tentent de le démasquer.

> **État du projet : première version jouable.** Salon par code, rôles secrets, pioche, cartes programmées, joker, devinette de l'auteur, vote et classement. Testée en local avec une base simulée, pas encore sur un vrai projet Supabase ni sur de vrais téléphones.

## Mettre en ligne

1. Supabase → **Authentication → Sign In / Providers** : activer **Anonymous sign-ins**.
2. Supabase → **SQL Editor** : exécuter `supabase/migrations/20261230163853_initial_game_schema.sql` (sauf s'il est déjà appliqué), puis `20261230220000_gameplay.sql`.
3. GitHub → **Settings → Secrets and variables → Actions → Variables** : créer `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. GitHub → **Settings → Pages → Source : GitHub Actions**, puis fusionner dans `main`.

Pour tester seul sur un ordinateur : ouvrir cinq onglets avec `?p=1` à `?p=5` à la fin de l'adresse.

## Règles de cette version

- 5 à 8 joueurs ; 3 ou 5 cartes par manche.
- La carte suivante attend que la précédente soit validée (pause automatique).
- Un seul vote juste démasque le Directeur.
- Pas de notification système : la page doit rester ouverte pour sonner (l'écran reste allumé pendant la manche quand le navigateur le permet).

## Sommaire

- [Technologies](#technologies)
- [Lancer le projet en local](#lancer-le-projet-en-local)
- [Commandes disponibles](#commandes-disponibles)
- [Configuration Supabase](#configuration-supabase)
- [Déploiement sur GitHub Pages](#déploiement-sur-github-pages)
- [Structure du dépôt](#structure-du-dépôt)
- [Sécurité](#sécurité)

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

## Sécurité

Les tables restent fermées (RLS sans politique) : le navigateur passe uniquement par des fonctions qui ne renvoient jamais l'auteur d'une carte ni le rôle d'un autre joueur.
