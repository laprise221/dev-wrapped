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
   dépôts (`github.com/ton-pseudo/...`). Pour aller plus loin, copie `.env.example` en `.env`, par exemple pour
   ajouter un `GITHUB_TOKEN` (contributions privées, PR, reviews) ou choisir les dossiers à analyser.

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
stats work with no setup. If the [GitHub CLI](https://cli.github.com) is installed and logged in (`gh auth login`),
its token is picked up automatically too, which adds private contributions, PRs and reviews.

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
