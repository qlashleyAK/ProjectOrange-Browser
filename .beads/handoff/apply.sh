#!/usr/bin/env bash
# Adds this branch's beads to the board (see .beads/HANDOFF.md). Safe to re-run: the import upserts by ID.
set -euo pipefail
bd dolt pull
bd import .beads/handoff/headset.jsonl
bd show projectorange-browser-nnh
bd dolt push
