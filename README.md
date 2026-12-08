# Site du tournoi Brawlhalla Cheshirre

![Aperçu du site](apercus/apercu_page_publique.png)

Le site tient dans un seul fichier, `index.html`. Les données (joueurs, inscriptions, bracket) sont stockées dans **Supabase** (gratuit), ce qui permet :
- à **tout le monde** de voir la page et de s'inscrire, sans compte ;
- à **vous deux seulement** de valider les inscriptions et de modifier le tournoi, avec un e-mail et un mot de passe ;
- une **mise à jour en direct** pour tous les spectateurs, sans recharger la page.

Pour tester tout de suite : ouvre `index.html` dans ton navigateur. Sans configuration, le site tourne en **mode démo** : tout fonctionne, mais rien n'est en ligne. Ajoute `?vue=public` à l'adresse pour voir la page comme un spectateur.

---

## 1. Créer la base Supabase (10 min)

1. Va sur **supabase.com**, crée un compte, puis **New project** (région : *West EU (Paris)* ou *Central EU (Frankfurt)*). Garde le mot de passe de la base quelque part, il ne servira plus.
2. Récupère `setup.sql` (envoyé à part, il n'est pas dans ce dépôt) et **remplace les deux e-mails** de la partie 3 par celui du streamer et le tien.
3. Dans Supabase : **SQL Editor** → **New query** → colle tout le contenu de `setup.sql` → **Run**. Ça doit afficher « Success ».

## 2. Créer vos deux comptes admin

1. **Authentication** → **Users** → **Add user** → **Create new user**.
2. Mets l'e-mail du streamer et un mot de passe, puis coche **Auto Confirm User**. Recommence pour ton compte.
   Les e-mails doivent être **exactement** ceux écrits dans `setup.sql`.
3. **Bloque les nouvelles inscriptions de comptes** : **Authentication** → **Sign In / Providers** → **Email** → désactive **Allow new users to sign up** → **Save**.
   (Même sans ça, un compte créé par quelqu'un d'autre ne pourrait rien modifier, mais c'est plus propre.)

## 3. Relier le site à Supabase

1. Dans Supabase : **Project Settings** → **API** (ou **Data API**). Copie le **Project URL** et la clé **anon public**.
2. Ouvre `index.html` avec un éditeur de texte et colle-les en haut du fichier :
   ```js
   const SUPABASE_URL = "https://xxxxxxxx.supabase.co";
   const SUPABASE_ANON_KEY = "eyJhbGciOi...";
   ```
   La clé *anon* est faite pour être publique : c'est la base (les règles du fichier SQL) qui empêche les gens de modifier.
   Ne mets **jamais** la clé *service_role* dans le site.

## 4. Mettre le site en ligne (gratuit)

**Option simple : Netlify Drop**
Va sur **app.netlify.com/drop**, glisse le dossier qui contient `index.html` : tu obtiens un lien direct à partager.

**Option GitHub Pages**
1. Crée un dépôt (par exemple `tournoi-cheshirre`) et envoie `index.html` dedans.
2. **Settings** → **Pages** → *Branch* : `main`, dossier `/ (root)` → **Save**.
3. Le site sera sur `https://TON-PSEUDO.github.io/tournoi-cheshirre/`.

## 5. Utiliser le site

- **Se connecter** : lien **Connexion admin**, tout en bas de la page. Le panneau de gestion apparaît.
- **Pendant les inscriptions** : les joueurs remplissent pseudo + élo. Vous les voyez dans « Inscriptions en attente » : **✓ Valider** ou **✕** pour refuser.
- **Lancer le tournoi** : choisis le placement (**selon l'élo** ou **au hasard**), puis **Générer le bracket**. Le statut passe en « En cours » et les inscriptions se ferment toutes seules.
- **Résultats** : clique sur le nom du gagnant de chaque match (reclique pour annuler). Les scores sont facultatifs. Quand la finale a un gagnant, le champion s'affiche et le statut passe en « Terminé ».
- **Renommer un joueur** ou corriger son élo : directement dans la liste des participants, ça se met à jour partout.

## 6. Afficher le bracket sur le stream (OBS)

Ajoute une **Source navigateur** avec l'adresse du site suivie de `?obs=1`, par exemple :
`https://ton-site.netlify.app/?obs=1`
Taille conseillée : **1920 × 1080**. Le fond est transparent et seul le bracket s'affiche, mis à jour en direct.
