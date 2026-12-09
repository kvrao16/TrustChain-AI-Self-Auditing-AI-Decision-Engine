#!/usr/bin/env bash
# TrustChain AI - start backend + frontend (macOS / Linux / Git Bash). Ctrl+C stops both.
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
[ -f "$ROOT/ml/artifacts/model.joblib" ] || { python "$ROOT/ml/build_dataset.py"; python "$ROOT/ml/train.py"; }
[ -d "$ROOT/frontend/node_modules" ] || (cd "$ROOT/frontend" && npm install)
(cd "$ROOT/backend" && python -m uvicorn app.main:app --host 127.0.0.1 --port 8000) &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT
cd "$ROOT/frontend" && npm run dev
