# Site du tournoi Brawlhalla Cheshirre

![Aperçu du site](apercus/apercu_page_publique.png)

- **Tout le monde** voit le tournoi en direct et peut s'inscrire avec son **pseudo** et son **élo**.
- **Seuls deux comptes**, `cheshirre` et `hamster`, peuvent valider les inscriptions, générer le bracket et entrer les résultats.
- La page se met à jour **toute seule** chez tous les spectateurs.
- `?obs=1` à la fin de l'adresse affiche le bracket seul, sur fond transparent, pour OBS.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page (structure + design) |
| `app.js` | Le fonctionnement (inscriptions, bracket, connexion admin) |
| `config.js` | **La seule chose à remplir** : l'adresse et la clé publique de la base Supabase |
| `vendor/supabase.js` | La bibliothèque officielle Supabase (version 2.120.0), hébergée ici plutôt que sur un site externe |

Sans `config.js` rempli, le site tourne en **mode démo** (bandeau orange) : tout marche, mais seulement dans ton navigateur.

## Mise en place

### 1. Créer la base de données (Supabase, gratuit)
1. Crée un compte sur supabase.com, puis **New project**. Région : *West EU (Paris)*.
2. **SQL Editor** → **New query** → colle tout `setup.sql` (fourni à part, il n'est pas dans ce dépôt) → **Run**.

### 2. Créer les deux comptes admin
1. **Authentication** → **Users** → **Add user** → **Create new user**.
2. E-mail : `cheshirre@tournoi-cheshirre.com`, un mot de passe solide (12 caractères minimum), **Auto Confirm User** coché.
3. Recommence avec `hamster@tournoi-cheshirre.com`.
4. Sur le site, vous vous connectez juste avec l'identifiant **`cheshirre`** ou **`hamster`** + le mot de passe. L'adresse e-mail est seulement technique : aucun mail n'est jamais envoyé.

### 3. Fermer la porte aux autres comptes
- **Authentication** → **Sign In / Providers** → **Email** → désactive **Allow new users to sign up** → **Save**.
- Toujours dans **Email**, mets **Minimum password length** à **12**.

### 4. Relier le site à la base
**Project Settings** → **API** : copie le **Project URL** et la clé **anon public**, puis colle-les dans `config.js`.
La clé *anon* est publique par conception. Ne mets **jamais** la clé *service_role* dans le site.

### 5. Mettre en ligne (GitHub Pages)
**Settings** → **Pages** → *Deploy from a branch* → **main** / **(root)** → **Save**.
Adresse : `https://pcurty.github.io/tournoi-cheshirre/`

## Sécurité

| Protection | Ce qu'elle empêche |
|---|---|
| Règles RLS de la base | Un visiteur ne peut que **lire** et **envoyer une inscription**. Modifier le tournoi, valider ou supprimer : réservé aux deux admins. |
| Liste d'admins dans la base | Un compte créé par quelqu'un d'autre ne peut rien modifier. La liste n'est pas lisible depuis le site. |
| Droits par colonne | Un visiteur ne peut envoyer **que** pseudo + élo : impossible de s'auto-valider ou de truquer la date. |
| Contrôles sur les données | Pseudo de 2 à 32 caractères (lettres, chiffres, espace, `_ . -`), élo entre 0 et 4000, pas de doublon. |
| Anti-spam | 15 inscriptions par minute au maximum, 128 en tout, uniquement pendant la phase « Inscriptions ». |
| Inscriptions fermées automatiquement | Plus aucune inscription possible dès que le tournoi passe « En cours ». |
| Affichage sécurisé | Les pseudos sont toujours affichés comme du texte : impossible d'injecter du code dans la page. |
| Content Security Policy | La page refuse tout script venant d'ailleurs que du site lui-même. |
| Limite de connexion Supabase | Les essais de mot de passe à répétition sont bloqués temporairement. |
