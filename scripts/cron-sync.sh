#!/usr/bin/env bash
# Rulat de cron pe server (o dată pe oră): verifică sursele scadente pe Portal Legislativ.
# Fiecare sursă are check_every_h în registru; cele nescadente sunt sărite.
set -euo pipefail
export PATH="$HOME/.local/node-hubstage/bin:$PATH"
cd /var/www/hubstage
echo "── $(date -Is)"
npm run --silent legal:sync 2>&1 | grep -v ExperimentalWarning
npm run --silent fx:sync 2>&1 | grep -v ExperimentalWarning || true
