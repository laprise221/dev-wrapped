# ✦ dev-wrapped

**Your year in code, Spotify Wrapped style.** One command reads your local git repositories, your GitHub activity and your
Claude Code history, then builds an animated story you can click through and a card you can share.

```bash
npx github:laprise221/dev-wrapped
```

No account, no upload, no dependency: everything runs on your machine and produces a single HTML file,
with a generated ambient soundtrack, full-screen on desktop and story-format on phones.

From a cloned folder: `npm start` (see the French quick start below for the step-by-step).

## 🇫🇷 Lancer le projet depuis le dossier

Prérequis : [Node.js](https://nodejs.org) 18 ou plus récent et [Git](https://git-scm.com). Aucune installation de paquets n'est nécessaire.

1. **Récupère le projet**

   ```bash
   git clone https://github.com/laprise221/dev-wrapped.git
   cd dev-wrapped
   ```

   Ou télécharge le ZIP depuis GitHub (bouton *Code → Download ZIP*), décompresse-le et ouvre un terminal dans le dossier.

2. **(Optionnel) Configure-le** : rien n'est obligatoire. Ton pseudo GitHub est trouvé tout seul dans l'adresse de tes
   dépôts (`github.com/ton-pseudo/...`), et ta connexion GitHub aussi dans la plupart des cas
   (voir [Le token GitHub](#-le-token-github-facultatif)). Pour choisir les dossiers à analyser ou la langue,
   copie `.env.example` en `.env`.

3. **Lance-le**

   ```bash
   npm start
   ```

   ou, ce qui revient au même, `node bin/cli.js`. Les options se passent après `--` avec npm :
   `npm start -- --user ton-pseudo --year 2025`.

4. Le fichier `dev-wrapped-<année>.html` est créé dans le dossier et **s'ouvre tout seul dans ton navigateur**.
   - clic à droite ou flèche → : slide suivante ; clic à gauche ou flèche ← : slide précédente
   - espace : pause ; **M** : couper ou remettre la musique (elle démarre au premier clic, les navigateurs bloquent le son automatique)
   - dernière slide : **Télécharger la carte** pour obtenir l'image PNG à partager

Sur ordinateur, le Wrapped s'affiche en plein écran ; sur téléphone (ou une fenêtre étroite), il garde le format story vertical.

## 🔑 Le token GitHub (facultatif)

### À quoi il sert

Sans token, le script ne voit de GitHub que ce que tout le monde voit sur ton profil : tes dépôts **publics** et ton
nombre de contributions. Avec un token, GitHub sait que c'est toi et donne aussi :

- tes dépôts **privés** créés dans l'année ;
- tes contributions dans des dépôts privés ;
- le nombre de **pull requests**, d'**issues** et de **reviews** ;
- les commits par dépôt selon GitHub.

Tes commits sont de toute façon comptés depuis les dépôts présents sur ton ordinateur, privés compris :
le token ajoute surtout ce qui est sur GitHub mais pas sur ta machine.

### Le script le trouve souvent tout seul

Il essaie, dans cet ordre :

1. un `GITHUB_TOKEN` écrit dans ton `.env` ;
2. la connexion de la [CLI GitHub](https://cli.github.com), si tu as fait `gh auth login` ;
3. **la connexion GitHub que Git a enregistrée** quand tu as fait un `git push` ou un `git clone` en HTTPS
   (Gestionnaire d'identifiants Git sur Windows, Trousseau sur macOS).

Si l'une marche, tu n'as rien à faire : le terminal affiche `signed in with ...`. Le token n'est utilisé que pour
**lire** tes statistiques. Il n'est jamais affiché ni écrit dans le Wrapped. Pour désactiver l'option 3, mets
`WRAPPED_NO_GIT_CREDENTIAL=1` dans ton `.env`.

### Si aucun token n'est trouvé

Le script te prévient **dès le lancement, avant de générer ton Wrapped** : il affiche ce qui manquera (dépôts privés,
contributions privées, pull requests) et comment ajouter un token, puis demande
`Continuer sans tes dépôts privés ? [O/n]`. Réponds `n` pour t'arrêter et ajouter ton token, ou appuie sur Entrée
pour continuer en mode public. Dans ce cas, le Wrapped l'indique aussi sur la slide GitHub.
Pour ne pas avoir la question (scripts, CI) : `npm start -- --yes`.

### Créer un token à la main

Seulement si le script t'a prévenu qu'aucun token n'a été trouvé et que tu veux tes stats privées.

1. Sur [github.com](https://github.com), clique sur ta **photo de profil** en haut à droite, puis **Settings**.
2. Tout en bas du menu de gauche : **Developer settings**.
3. **Personal access tokens** → **Tokens (classic)** → **Generate new token** → **Generate new token (classic)**.
   Lien direct : <https://github.com/settings/tokens/new>
4. Remplis le formulaire :
   - **Note** : `dev-wrapped` (pour t'en souvenir) ;
   - **Expiration** : 7 ou 30 jours suffisent, tu n'en as besoin qu'au moment de générer ton Wrapped ;
   - **Scopes** : coche **`read:user`**. Coche aussi **`repo`** seulement si tu veux le détail de tes dépôts privés
     (attention : ce droit permet aussi de modifier tes dépôts, d'où l'intérêt d'une expiration courte).
5. Clique sur **Generate token** en bas de la page, puis copie le token qui commence par `ghp_`.
   GitHub ne le montre **qu'une seule fois**.
6. Dans le dossier du projet, crée un fichier `.env` (ou copie `.env.example`) et ajoute la ligne :

   ```ini
   GITHUB_TOKEN=ghp_tonTokenIci
   ```

7. Relance `npm start`. Le terminal doit afficher `signed in with your GITHUB_TOKEN`.

Le fichier `.env` est ignoré par Git : ton token ne sera jamais envoyé sur GitHub avec le projet.
Ne le partage avec personne, et supprime-le depuis la même page GitHub quand tu n'en as plus besoin.

## What's in your Wrapped

| Slide | Where it comes from |
| --- | --- |
| Commits, lines added and removed, active repos | every git repo found on your disk |
| **Top projects**, ranked across git *and* Claude | git + Claude Code |
| Top languages ("your genres") | lines you added, by file type |
| GitHub contributions, PRs, issues, reviews, stars | GitHub API |
| New projects started this year | GitHub, or the first commit of local repos |
| Activity calendar, longest streak, busiest day | all sources |
| Peak hour and favourite weekday | all sources |
| Tokens exchanged with Claude, API-equivalent cost | `~/.claude` transcripts |
| Hours in session, prompts, longest session | `~/.claude` transcripts and history |
| Tools Claude used most, favourite model, lines it wrote | `~/.claude` transcripts |
| **You + Claude**: commits on Claude days vs other days, most assisted project, 100% handmade project | git × Claude |
| Words you repeat in commit messages, biggest commit, first commit | git |
| Your dev personality and badges | all sources |

The cross-source stats ("You + Claude", the combined project ranking) are what other Wrapped tools can't do:
they only see one source each.

## Setup (optional)

It works with zero config. To go further, copy [`.env.example`](.env.example) to `.env` in the folder where you run
the command, or to `~/.dev-wrapped.env`:

```ini
GIT_SCAN_DIRS=~/code,~/school      # where your projects live (default: home folder)
GIT_EMAILS=me@example.com,me@uni.edu  # every email you commit with
GITHUB_USERNAME=octocat            # only if auto-detection picks the wrong account
GITHUB_TOKEN=ghp_...               # private contributions, PRs, reviews
WRAPPED_LANG=fr                    # fr or en
```

Your GitHub username is detected from the remotes of your local repos (`github.com/<you>/...`), so public GitHub
stats work with no setup. For private repos, PRs and reviews, a token is looked up automatically, in order:
`GITHUB_TOKEN` from `.env`, the [GitHub CLI](https://cli.github.com) login, then the GitHub login Git saved when you
last pushed over HTTPS (opt out with `WRAPPED_NO_GIT_CREDENTIAL=1`). It is only used for read-only queries and never
written to the output. To create one by hand, see the French section *Le token GitHub* above
(<https://github.com/settings/tokens/new>, scope `read:user`, plus `repo` for private repo details).

Every setting also exists as a flag: `npx github:laprise221/dev-wrapped --help`.

## Tips

- **Claude Code deletes old transcripts after 30 days by default**, so token counts only go back that far.
  Prompt counts and sessions still come from `~/.claude/history.jsonl`, which keeps everything.
  To keep a full year of tokens for next time, add `"cleanupPeriodDays": 400` to `~/.claude/settings.json`.
- The cost is an estimate at public API prices. On a Pro or Max plan you don't pay per token.
- The HTML story contains project names and commit messages. The PNG card only contains overall stats,
  so it's the one to share.

## Use it as a Claude skill

Copy [`skill/dev-wrapped`](skill/dev-wrapped) into `~/.claude/skills/`, then ask Claude Code *"show me my wrapped"*.
Claude runs the command and sums up your year.

## Privacy

dev-wrapped reads git, `~/.claude` and (only if you configure it) the GitHub API. It sends nothing anywhere else.
Your token stays in your `.env`, which is git-ignored.

## License

MIT
