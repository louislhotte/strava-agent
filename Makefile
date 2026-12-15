.PHONY: install backend frontend dev build typecheck api test lint

install:
	cd backend && npm install
	cd backend && uv sync
	cd frontend && npm install

# FastAPI backend (being ported from Express; served on API_PORT to run side by side)
API_PORT ?= 8001
api:
	cd backend && uv run uvicorn app.main:app --reload --port $(API_PORT)

test:
	cd backend && uv run pytest

lint:
	cd backend && uv run ruff check . && uv run ruff format --check .

backend:
	cd backend && npm run dev

frontend:
	cd frontend && npm run dev

dev:
	@echo "Starting Strava Pulse backend (http://localhost:8000) and frontend (http://localhost:5173)..."
	@trap 'kill 0' INT TERM; \
		(cd backend && npm run dev) & \
		(cd frontend && npm run dev) & \
		wait

typecheck:
	cd backend && npm run typecheck
	cd frontend && npm run typecheck

build:
	cd backend && npm run build
	cd frontend && npm run build
