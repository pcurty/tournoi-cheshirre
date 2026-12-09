# Tournoi Brawlhalla · Cheshirre

Le site des tournois Brawlhalla de la commu [Cheshirre](https://twitch.tv/cheshirre).

👉 **https://pcurty.github.io/tournoi-cheshirre/**

![Aperçu](apercus/apercu_page_publique.png)

## Pour les joueurs

Tu vas sur le site, tu mets ton pseudo, ton Discord et ton élo, et c'est envoyé. L'équipe valide ton inscription avant le début du tournoi.

Pendant le tournoi, le bracket se met à jour tout seul : pas besoin de recharger la page.

## Pour les orgas

Connexion en bas de la page (« Connexion admin »).

- **Avant** : on met le nom et la date du tournoi, puis on valide les inscriptions au fur et à mesure.
- **Lancement** : « Générer le bracket ». Les joueurs sont placés selon leur élo (ou au hasard) et les inscriptions se ferment.
- **Pendant** : « ▶ EN COURS » sur le match qui se joue, puis un clic sur le gagnant. Il passe au tour suivant.
- **Fin** : le champion s'affiche en haut de la page.

Le bouton « Copier les @Discord » permet de ping tous les participants d'un coup.

## Sur le stream

Dans OBS, ajoute une source navigateur avec cette adresse :

```
https://pcurty.github.io/tournoi-cheshirre/?obs=1
```

Elle affiche seulement le bracket, sur fond transparent, en 1920×1080.

## Modifier le site

Tout ce qui est poussé sur `main` est mis en ligne automatiquement en une trentaine de secondes.
