# re-uuind

Organise simplement ta vie : emplois du temps (pro / perso / rapide), bloc-notes 3 modes, social façon Instagram, rappels (notes rapides, coiffeur).
Application **Rust (Tauri 2)** : Windows / macOS / Linux + Android (téléphone et tablette, portrait et paysage). Serveur **Cloudflare Workers + D1** (gratuit).

```
ui/            interface (HTML/CSS/JS, sans build)  ← testable tout de suite
src-tauri/     coque Rust (fenêtre, notifications, ouverture de l'app d'origine d'une note)
cloudflare/    API en ligne (Worker + base D1)
```


## 0. Publier l'app pour tes amis (Windows + Android) — une seule fois à configurer
Tout est automatique avec **GitHub Actions** (gratuit) : à chaque nouvelle version, GitHub construit l'installeur Windows et l'APK Android et les met en téléchargement.

1. **GitHub** : crée un compte puis un dépôt **public** « re-uuind » (public = lien de téléchargement ouvert à tes amis). Envoie-y tout le contenu de ce dossier (y compris le dossier caché `.github`). Avec Git : `git init && git add . && git commit -m "v0.2.0" && git branch -M main && git remote add origin https://github.com/TON-PSEUDO/re-uuind.git && git push -u origin main`.
2. **Cloudflare** (serveur gratuit, sans carte) : crée un compte, puis *My Profile → API Tokens → Create Token → modèle « Edit Cloudflare Workers »* et ajoute la permission **D1 : Edit**. Note aussi ton **Account ID** (page d'accueil du compte). Va une fois dans *Workers & Pages* pour choisir ton sous-domaine `workers.dev`.
3. **Secrets GitHub** : dépôt → *Settings → Secrets and variables → Actions → New repository secret*. Ajoute `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ANDROID_KEYSTORE_BASE64` et `ANDROID_KEYSTORE_PASSWORD` (les deux derniers sont dans le fichier `CLES-A-COLLER-DANS-GITHUB.txt`, à ne jamais partager).
4. **Publier** : dépôt → *Releases → Draft a new release* → tag `v0.2.0` → *Publish*. Attends ~15–25 min (onglet *Actions*). Tu obtiens `re-uuind-windows-setup.exe` et `re-uuind-android.apk` sur la page de la release : c'est **le lien à envoyer à tes amis**. Le serveur est déployé et son adresse est intégrée à l'app.
5. **Mettre à jour** : publie une nouvelle release (`v0.2.1`…). Dans l'app : **Réglages → Mise à jour → Vérifier** puis *Télécharger et installer* (l'app vérifie aussi seule une fois par jour). Si tu préfères construire toi-même un installeur, publie simplement le fichier dans une release : l'app le trouvera.

Android : à la première installation il faut autoriser « Installer des applis inconnues » pour le navigateur.

## Fonctions en ligne
- **Compte** pseudo + mot de passe (dérivé sur l'appareil, jamais envoyé en clair). « J'ai déjà un compte » = retrouve emploi du temps, notes, documents ≤ 25 Mo, sport sur un autre appareil (dernier modifié gagne).
- **Messages** (Social → Messages) : discussions privées et salons `#nom`, façon Slack. Fichiers ≤ 25 Mo : stockés 30 jours sur le serveur (D1 gratuit, 250 Mo max par personne). **Plus gros** : envoi **direct d'appareil à appareil** (WebRTC) — par le Wi-Fi local si vous êtes sur le même réseau, sinon par Internet ; l'envoyeur doit garder l'app ouverte. Aucune limite de taille, aucun coût.
- **Recherche globale** : bouton 🔍 ou `Ctrl+K` / `/`.
- **Widgets** : prochain cours, prochaine évaluation (J-x), eau, messages — en haut de l'emploi du temps.
- **Cours liés** : type Cours / Évaluation (rouge) / Événement (doré), notes et documents rattachés (bleu), accessibles en touchant le cours.
- **Importer** un calendrier `.ics` (Google Agenda, Samsung, Outlook…) ; corbeille 🗑 (1 clic = choisir, 2 clics = tout supprimer).

Limites connues : les widgets d'écran d'accueil Android et le menu « Partager vers re-uuind » demandent du code Android natif (Kotlin) non inclus ; l'ouverture de fichiers reçus sur Android (blob/téléchargement) est à valider sur téléphone.

## 1. Tester l'interface tout de suite (aucune install)
Ouvre un terminal dans `ui/` puis : `python -m http.server 8123` → http://localhost:8123
Sans serveur configuré l'app est en **mode démo local** (comptes fictifs @lea, @noah, @ines).

## 2. App PC (Windows)
Prérequis : Rust (https://rustup.rs), Node.js, et "Microsoft C++ Build Tools" (cases "Développement Desktop en C++").
```
npm install
npx tauri icon app-icon.png     # génère toutes les icônes
npm run dev                     # lance l'app
npm run build                   # installeur .msi / .exe dans src-tauri/target/release/bundle
```

## 3. App Android (téléphone + tablette, portrait + paysage)
Prérequis : Android Studio (SDK + NDK), variables `ANDROID_HOME` et `NDK_HOME`, puis :
```
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm run android:init
npm run android:dev             # sur téléphone branché (débogage USB)
npm run android:build           # APK
```
L'orientation n'est pas verrouillée : l'interface s'adapte en vertical comme en horizontal.

## 4. Serveur gratuit Cloudflare
```
npx wrangler login
npx wrangler d1 create re-uuind                 # copie le database_id dans cloudflare/wrangler.toml
npx wrangler d1 execute re-uuind --remote --file=cloudflare/schema.sql
npm run api:deploy                              # te donne https://re-uuind-api.<toi>.workers.dev
```
Dans l'app : **Réglages → Serveur Cloudflare** → colle l'URL → Enregistrer. (Si ton domaine n'est pas `*.workers.dev`, ajoute-le dans `connect-src` de `src-tauri/tauri.conf.json`.)

> Photos : les images sont réduites sur l'appareil (≈300 Ko max par photo, 3 par publication, photo de profil ≈40 Ko) et stockées dans D1. Pour beaucoup d'utilisateurs, passer à Cloudflare R2 sera plus adapté.
> Si tu as déjà créé la base avec l'ancienne version : exécute les deux lignes `ALTER TABLE` en bas de `cloudflare/schema.sql`.

## Navigation (menu 3DS)
- **Portrait** : barre ronde de 4 cubes transparents, 2 devant. Glisse le doigt (ou la souris) pour la faire tourner, elle se remet en place au relâchement. Appui sur un bord = un cran. Appui sur un cube de devant = ouvre (il grossit). PC : flèches ◀ ▶ ou molette = un cran.
- **Paysage / PC** : accueil avec les 4 cubes, flèches ou souris pour choisir, Entrée ou clic pour ouvrir.

## Sport
Page **Sport** (5e icône) : eau du jour avec barre de progression (≈ 33 ml/kg, +0,5 L en climat chaud ou jour de séance), IMC avec jauge (seuils asiatiques si coché), objectif de poids, courbe de poids, repas, séances dans un emploi du temps dédié (visibles aussi dans le perso) et carnet de séances. Données gardées sur l'appareil.
Les cubes sont de vrais cubes 3D (WebGL) à angles arrondis : `ui/cube3d.js`.

## 5. Mettre tes sons
Dépose tes fichiers dans `ui/sounds/` et déclare-les dans `ui/sounds/index.json` :
`{"tap":"tap.ogg","open":"open.ogg","back":"back.ogg","success":"success.ogg","pop":"pop.ogg","swoosh":"swoosh.ogg","vote":"vote.ogg","hold":"hold.ogg"}`
Les noms absents gardent un son synthétisé.

## Ce qui est fait / limites connues
- Fait : onboarding (rappel notes rapides, garçon/fille, dernier + prochain coiffeur, moyenne communautaire par sexe), 3 emplois du temps répétables (semaine/mois/an), notes (rapide avec date + report au volet rapide, texte, long terme local), import de notes (tout ou sélection), appui long animé, copie d'emploi du temps avec autorisation, votes Oui/Non affichés sur l'emploi du temps, publication/téléchargement d'emplois du temps, likes, abonnements.
- **Compatibilité blocs-notes Android** : Android n'autorise pas une app à lire les notes de Samsung Notes & co. L'import passe par les fichiers que ces apps exportent (txt, md, html, pdf, images, sdocx). « Ouvrir l'app d'origine » nécessite un lien enregistré à l'import ; un vrai partage direct ("Partager vers re-uuind") demande un petit plugin Android natif (Kotlin) : étape suivante.
- Les rappels fonctionnent app ouverte / en tâche de fond tant que le système ne la tue pas ; des rappels planifiés natifs (AlarmManager) sont l'étape suivante pour être 100 % fiable app fermée.
- Compte anonyme par appareil (pas de mot de passe) : si tu perds l'appareil, tu perds le compte. À renforcer avant une diffusion publique (modération, signalement, suppression de compte).
- Le code Rust/Tauri et Android n'a pas pu être compilé dans l'environnement où il a été écrit : l'interface et l'API ont été testées, pas le build natif.
