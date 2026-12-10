---
name: dev-wrapped
description: Generate the user's "Dev Wrapped", a Spotify-Wrapped-style story of their year in code (git commits, GitHub activity, Claude Code usage). Use when the user asks for their wrapped, year in review, coding recap or yearly dev stats.
---

# Dev Wrapped

1. Run the generator from the user's home folder (it needs Node 18+ and git):

   ```
   npx -y github:laprise221/dev-wrapped --json
   ```

   Pass `--year <YYYY>` if the user names a year, `--dirs <folders>` if they say where their projects live,
   and `--lang fr` or `--lang en` to match the language of the conversation.
   If the user gave a GitHub username, add `--user <login>`. Never ask for or type a GitHub token yourself:
   if they want private stats, tell them to put `GITHUB_TOKEN` in a `.env` file or run `gh auth login`.

2. The command prints the path of an HTML story and opens it in the browser. It also writes a `.json` file next to it.

3. Read the JSON and give the user a short, upbeat recap in a few lines: top project, commits, active days,
   longest streak, Claude hours and tokens, and their dev personality. Point them to the HTML file for the full story
   and the shareable card.

All data stays on the user's machine; only GitHub's API is contacted, and only when a username or token is set.
