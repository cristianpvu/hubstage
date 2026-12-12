#!/usr/bin/env bash
# Instalează timerul systemd pentru ciclul juridic. Rulat cu sudo, pe server:
#   sudo bash /var/www/hubstage/deploy/install-legal-timer.sh
set -euo pipefail
cd "$(dirname "$0")"
install -m 0644 hubstage-legal.service /etc/systemd/system/hubstage-legal.service
install -m 0644 hubstage-legal.timer /etc/systemd/system/hubstage-legal.timer
systemd-analyze verify /etc/systemd/system/hubstage-legal.service /etc/systemd/system/hubstage-legal.timer
systemctl daemon-reload
systemctl enable --now hubstage-legal.timer
systemctl list-timers hubstage-legal.timer --no-pager
echo "OK: ciclul juridic rulează din oră în oră. Primul ciclu acum: sudo systemctl start hubstage-legal.service"
echo "Log: journalctl -u hubstage-legal -n 50 --no-pager"
