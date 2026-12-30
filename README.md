# Le Directeur

Jeu de soirée web mobile-first pour 5 à 8 joueurs.

## Stack
- React + Vite
- Tailwind CSS v4
- Supabase : Postgres, Auth et Realtime
- GitHub Pages pour les aperçus de test

## Démarrage local
```bash
npm install
cp .env.example .env.local
npm run dev
```

Renseigner les variables Supabase dans `.env.local`.

## Build
```bash
npm run build
npm run preview
```

## Déploiement de test
Le workflow GitHub Actions `.github/workflows/deploy-pages.yml` construit et publie le site sur GitHub Pages à chaque push sur `main`.

URL attendue : `https://gameforgeexperience-prog.github.io/Le-directeur/`.

Dans GitHub, vérifier que **Settings → Pages → Build and deployment → Source** est réglé sur **GitHub Actions**.

## Base de données
Le schéma initial est dans `supabase/migrations/20261230163853_initial_game_schema.sql`.

Les tables sont volontairement protégées par RLS sans accès client direct à ce stade. Les politiques et fonctions RPC devront être ajoutées avant d'activer les actions multijoueurs. Les rôles secrets sont stockés dans le schéma privé et ne sont pas publiés dans Realtime.

## État
Socle technique créé. Les écrans, règles de jeu, flux d'authentification anonyme, RPC sécurisées et tests multi-joueurs restent à construire.
