#!/usr/bin/env bash
# Adds this branch's bead to the board (see .beads/HANDOFF.md). Safe to re-run: the import upserts by ID.
set -euo pipefail
bd dolt pull
bd import .beads/handoff/visual-overhaul.jsonl
bd show projectorange-browser-aue
bd dolt push
