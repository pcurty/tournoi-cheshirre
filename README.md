# Site du tournoi Brawlhalla Cheshirre

**En ligne : https://pcurty.github.io/tournoi-cheshirre/**

![Aperçu du site](apercus/apercu_page_publique.png)

- **Tout le monde** voit le tournoi en direct et peut s'inscrire avec son **pseudo**, son **pseudo Discord** et son **élo**.
- **Seuls les deux admins** (le streamer et le modérateur) peuvent valider les inscriptions, générer le bracket et entrer les résultats.
- La page se met à jour **toute seule** chez tous les spectateurs.
- `?obs=1` à la fin de l'adresse affiche le bracket seul, sur fond transparent, pour OBS.

## Fonctionnalités

| | |
|---|---|
| Inscription publique | Pseudo Brawlhalla + pseudo Discord + élo, validée ensuite par un admin |
| Badge de rang | Étain, Bronze, Argent, Or, Platine ou Diamant, calculé depuis l'élo ranked 1v1 |
| Pseudo Discord privé | Stocké à part, **lisible uniquement par les admins**. Bouton pour copier tous les @ des participants |
| Bracket automatique | Élimination directe, placement selon l'élo ou au hasard, exempts gérés automatiquement |
| Match en cours | Bouton **▶ EN COURS** sur un match : surbrillance dans le bracket + bandeau en haut de la page |
| Champion | Carte du vainqueur affichée dès que la finale est jouée |
| Vue OBS | `https://pcurty.github.io/tournoi-cheshirre/?obs=1` (1920×1080, fond transparent) |

## Utilisation (admins)

1. **Connexion admin** en bas de la page → e-mail du compte + mot de passe.
2. Remplir le **nom** et la **date** du tournoi, laisser le statut sur **Inscriptions**, partager le lien.
3. **Valider ✓ ou refuser ✕** les inscriptions en attente. On peut aussi ajouter un joueur à la main ou corriger un pseudo / un élo.
4. Choisir le placement (élo ou hasard) → **Générer le bracket**. Le statut passe en **En cours** et les inscriptions se ferment.
5. Pendant le tournoi : **▶ EN COURS** sur le match joué, puis **clic sur le gagnant** (reclic pour annuler). Scores facultatifs.
6. La finale terminée, le tournoi passe en **Terminé** et le champion s'affiche.

**Ajouter ou changer un admin** : créer le compte dans Supabase (*Authentication → Users → Add user*, « Auto confirm » coché), puis ajouter son e-mail dans la table `admins` (*SQL Editor*).
**Mot de passe oublié** : le changer dans Supabase, *Authentication → Users → le compte → Reset / change password*.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page (structure + design) |
| `app.js` | Le fonctionnement (inscriptions, bracket, connexion admin) |
| `config.js` | L'adresse et la clé **publique** de la base Supabase |
| `vendor/supabase.js` | La bibliothèque officielle Supabase (2.120.0), hébergée ici plutôt que sur un site externe |
| `.github/workflows/pages.yml` | Republie le site automatiquement à chaque envoi sur `main` |

Aucun mot de passe, aucune adresse e-mail et aucune clé secrète ne sont dans ce dépôt : les comptes et la liste des admins vivent uniquement dans la base Supabase. Le script SQL de la base n'est volontairement pas publié ici.

## Sécurité

| Protection | Ce qu'elle empêche |
|---|---|
| Règles RLS de la base | Un visiteur ne peut que **lire** le tournoi et **s'inscrire**. Modifier, valider ou supprimer : réservé aux admins. |
| Liste d'admins dans la base | Un compte qui n'est pas dans la liste ne peut rien modifier. La liste n'est pas lisible depuis le site. |
| Création de comptes désactivée | Personne ne peut se créer un compte depuis l'extérieur. |
| Inscription par fonction contrôlée | Un visiteur ne peut envoyer que pseudo + Discord + élo : impossible de s'auto-valider. |
| Discord privé | Table séparée, absente du temps réel, lisible uniquement par les admins. |
| Contrôles sur les données | Pseudo de 2 à 32 caractères (lettres, chiffres, espace, `_ . -`), élo entre 0 et 4000, Discord au format officiel, pas de doublon. |
| Anti-spam | 15 inscriptions par minute au maximum, 128 en tout, uniquement pendant la phase « Inscriptions ». |
| Affichage sécurisé | Les pseudos sont toujours affichés comme du texte : impossible d'injecter du code dans la page. |
| Content Security Policy | La page refuse tout script venant d'ailleurs que du site lui-même. |
| Limite de connexion Supabase | Les essais de mot de passe à répétition sont bloqués temporairement. |
