#!/usr/bin/env bash
# Actualizează HubStage pe serverul DineDroid. Rulează de pe Mac:  ./scripts/deploy.sh
# (sau direct pe server: cd /var/www/hubstage && bash scripts/deploy.sh --local)
set -euo pipefail

if [[ "${1:-}" != "--local" ]]; then
  # Serverul și cheia vin din mediu, nu din repo:  HUBSTAGE_SSH=user@host [HUBSTAGE_SSH_KEY=~/.ssh/cheie] ./scripts/deploy.sh
  : "${HUBSTAGE_SSH:?setează HUBSTAGE_SSH=user@host}"
  exec ssh -F /dev/null ${HUBSTAGE_SSH_KEY:+-i "$HUBSTAGE_SSH_KEY"} "$HUBSTAGE_SSH" 'cd /var/www/hubstage && bash scripts/deploy.sh --local'
fi

export PATH="$HOME/.local/node-hubstage/bin:$PATH"
cd /var/www/hubstage
git pull --ff-only
npm ci --no-audit --no-fund
npm run db:init            # aplică schema și reîncarcă data/legal/*.json (nu atinge regulile deja verificate)
npm run build
pm2 reload ecosystem.config.cjs --update-env || pm2 start ecosystem.config.cjs
pm2 save
echo "HubStage actualizat: $(git log --oneline -1)"
