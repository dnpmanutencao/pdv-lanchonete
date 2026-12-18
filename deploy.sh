#!/usr/bin/env bash
# =============================================================================
# deploy.sh — Cria o repositório no GitHub, faz commit/push e ativa o
# GitHub Pages (branch main, pasta raiz).
#
# Uso:   ./deploy.sh [nome-do-repo] [public|private]
# Ex.:   ./deploy.sh pdv-lanchonete
# Requer: git e GitHub CLI (gh). Pages em repo privado exige plano pago.
# =============================================================================
set -euo pipefail

REPO="${1:-pdv-lanchonete}"
VIS="${2:-public}"
BRANCH="main"

cd "$(dirname "$0")"

for bin in git gh; do
  command -v "$bin" >/dev/null 2>&1 || { echo "Erro: '$bin' não encontrado. Instale: https://cli.github.com e https://git-scm.com"; exit 1; }
done

if [[ "$VIS" != "public" && "$VIS" != "private" ]]; then
  echo "Erro: visibilidade deve ser 'public' ou 'private'."; exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Fazendo login no GitHub CLI..."
  gh auth login --web --git-protocol https
fi
gh auth setup-git >/dev/null 2>&1 || true

OWNER="$(gh api user --jq .login)"
echo "Conta GitHub: $OWNER  |  Repositório: $OWNER/$REPO ($VIS)"

# GitHub Pages sem Jekyll (serve os arquivos como estão)
[[ -f .nojekyll ]] || touch .nojekyll

if [[ ! -d .git ]]; then
  git init -q
  git checkout -q -b "$BRANCH"
fi
git config user.name  >/dev/null 2>&1 || git config user.name  "$OWNER"
git config user.email >/dev/null 2>&1 || git config user.email "$OWNER@users.noreply.github.com"

git add -A
if git diff --cached --quiet; then
  echo "Nada novo para commitar."
else
  git commit -q -m "PDV Lanchonete & Sorveteria — deploy $(date '+%Y-%m-%d %H:%M')"
  echo "Commit criado."
fi

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$CURRENT_BRANCH" != "$BRANCH" ]]; then
  git branch -M "$BRANCH"
fi

if gh repo view "$OWNER/$REPO" >/dev/null 2>&1; then
  echo "Repositório já existe. Enviando alterações..."
  git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$OWNER/$REPO.git"
  git push -u origin "$BRANCH"
else
  echo "Criando repositório no GitHub..."
  gh repo create "$OWNER/$REPO" "--$VIS" \
    --description "ERP/PDV para lanchonete e sorveteria (Google Sheets + Drive, custo zero)" \
    --source=. --remote=origin --push
fi

echo "Ativando GitHub Pages..."
if gh api "repos/$OWNER/$REPO/pages" >/dev/null 2>&1; then
  gh api -X PUT "repos/$OWNER/$REPO/pages" -f "source[branch]=$BRANCH" -f "source[path]=/" >/dev/null
else
  gh api -X POST "repos/$OWNER/$REPO/pages" -f "source[branch]=$BRANCH" -f "source[path]=/" >/dev/null
fi

URL="$(gh api "repos/$OWNER/$REPO/pages" --jq .html_url 2>/dev/null || echo "https://$OWNER.github.io/$REPO/")"
ORIGIN="https://$OWNER.github.io"

cat <<EOF

=====================================================================
 Publicado!  (o primeiro build do Pages leva ~1 minuto)
 App:  $URL

 No Google Cloud › Credenciais › seu Client ID OAuth (Aplicativo da Web),
 adicione em "Origens JavaScript autorizadas":
     $ORIGIN
=====================================================================
EOF
