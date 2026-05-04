#!/usr/bin/env bash
# =============================================================================
# deploy.sh — Push this project to GitHub and deploy it to Vercel.
#
# What it does (idempotent — safe to run multiple times):
#   1. Verifies required CLIs (git, gh, vercel) are installed and authenticated.
#   2. Initializes a git repo if needed and makes an initial commit.
#   3. Creates a GitHub repo (if one doesn't already exist) and pushes `main`.
#   4. Links the local folder to a Vercel project (creating one if needed) and
#      deploys it. Vercel auto-imports from the connected GitHub repo so every
#      future `git push` triggers an automatic deployment.
#
# Required tools:
#   - git           https://git-scm.com/
#   - gh            https://cli.github.com/      (run `gh auth login` once)
#   - vercel        npm i -g vercel              (run `vercel login` once)
#
# Configurable via env vars or flags:
#   REPO_NAME        GitHub repo name              (default: arena-1v1)
#   VISIBILITY       public | private              (default: public)
#   VERCEL_PROJECT   Vercel project name           (default: $REPO_NAME)
#   PROD             1 to deploy to production     (default: 1)
#
# Examples:
#   ./deploy.sh
#   REPO_NAME=arena-fps VISIBILITY=private ./deploy.sh
#   PROD=0 ./deploy.sh        # preview deploy only
# =============================================================================
set -euo pipefail

# ---- defaults --------------------------------------------------------------
REPO_NAME="${REPO_NAME:-arena-1v1}"
VISIBILITY="${VISIBILITY:-public}"
VERCEL_PROJECT="${VERCEL_PROJECT:-$REPO_NAME}"
PROD="${PROD:-1}"
DEFAULT_BRANCH="main"

# ---- ui --------------------------------------------------------------------
BOLD=$'\033[1m'; DIM=$'\033[2m'; RED=$'\033[31m'; GRN=$'\033[32m'
YLW=$'\033[33m'; CYN=$'\033[36m'; RST=$'\033[0m'
log()   { printf "${CYN}▸${RST} %s\n" "$*"; }
ok()    { printf "${GRN}✓${RST} %s\n" "$*"; }
warn()  { printf "${YLW}!${RST} %s\n" "$*"; }
die()   { printf "${RED}✗ %s${RST}\n" "$*" >&2; exit 1; }
section(){ printf "\n${BOLD}== %s ==${RST}\n" "$*"; }

# ---- preflight -------------------------------------------------------------
section "Preflight checks"

command -v git    >/dev/null || die "git not installed. Install: https://git-scm.com/"
command -v gh     >/dev/null || die "GitHub CLI (gh) not installed. Install: https://cli.github.com/"
command -v vercel >/dev/null || die "Vercel CLI not installed. Install: npm i -g vercel"

if ! gh auth status >/dev/null 2>&1; then
  die "GitHub CLI is not authenticated. Run: gh auth login"
fi
ok "gh authenticated"

if ! vercel whoami >/dev/null 2>&1; then
  die "Vercel CLI is not authenticated. Run: vercel login"
fi
ok "vercel authenticated as $(vercel whoami 2>/dev/null)"

GITHUB_USER="$(gh api user -q .login)"
ok "GitHub user: ${GITHUB_USER}"
log "Repo:        ${GITHUB_USER}/${REPO_NAME} (${VISIBILITY})"
log "Vercel proj: ${VERCEL_PROJECT}"
log "Production:  $([ "$PROD" = "1" ] && echo yes || echo "no (preview)")"

# ---- git init --------------------------------------------------------------
section "Git repository"

if [ ! -d .git ]; then
  log "Initializing git repo"
  git init -q
  git symbolic-ref HEAD "refs/heads/${DEFAULT_BRANCH}"
else
  ok "Git repo already exists"
fi

# Ensure a sensible default branch name
current_branch="$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")"
if [ -z "$current_branch" ]; then
  git checkout -q -b "$DEFAULT_BRANCH"
elif [ "$current_branch" != "$DEFAULT_BRANCH" ]; then
  warn "Current branch is '${current_branch}', not '${DEFAULT_BRANCH}'."
  warn "Continuing on '${current_branch}' — Vercel will deploy from whatever you push."
  DEFAULT_BRANCH="$current_branch"
fi

# Stage and commit if there's anything to commit
git add -A
if ! git diff --cached --quiet; then
  if git rev-parse --verify HEAD >/dev/null 2>&1; then
    git commit -q -m "chore: deploy snapshot $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    ok "Committed local changes"
  else
    git commit -q -m "Initial commit: ARENA :: 1v1"
    ok "Created initial commit"
  fi
else
  ok "Working tree clean — nothing to commit"
fi

# ---- github repo -----------------------------------------------------------
section "GitHub repository"

if gh repo view "${GITHUB_USER}/${REPO_NAME}" >/dev/null 2>&1; then
  ok "Repo ${GITHUB_USER}/${REPO_NAME} already exists on GitHub"
else
  log "Creating repo ${GITHUB_USER}/${REPO_NAME} (${VISIBILITY})"
  gh repo create "${REPO_NAME}" --"${VISIBILITY}" --source=. --remote=origin --description "ARENA :: 1v1 — a Three.js FPS"
  ok "Created and linked remote 'origin'"
fi

# Make sure 'origin' remote is set
if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "https://github.com/${GITHUB_USER}/${REPO_NAME}.git"
  ok "Added remote origin"
fi

log "Pushing ${DEFAULT_BRANCH} to origin"
git push -u origin "${DEFAULT_BRANCH}"
ok "Pushed to GitHub: https://github.com/${GITHUB_USER}/${REPO_NAME}"

# ---- vercel deploy ---------------------------------------------------------
section "Vercel deployment"

# Link the directory to a Vercel project (creates if missing). Idempotent.
if [ -d .vercel ] && [ -f .vercel/project.json ]; then
  ok "Already linked to a Vercel project"
else
  log "Linking to Vercel project '${VERCEL_PROJECT}'"
  vercel link --yes --project "${VERCEL_PROJECT}" >/dev/null
  ok "Linked"
fi

if [ "$PROD" = "1" ]; then
  log "Deploying to production"
  url="$(vercel deploy --prod --yes)"
else
  log "Deploying preview"
  url="$(vercel deploy --yes)"
fi

ok "Deployed: ${url}"

cat <<EOF

${BOLD}${GRN}All done.${RST}

  GitHub:  https://github.com/${GITHUB_USER}/${REPO_NAME}
  Vercel:  ${url}

${DIM}Next pushes to '${DEFAULT_BRANCH}' will auto-deploy via the GitHub
integration. To make Vercel pick it up automatically, open the project on
vercel.com → Settings → Git, and connect the GitHub repo if it isn't already.${RST}
EOF
