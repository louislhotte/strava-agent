.PHONY: install backend frontend dev build typecheck test lint

API_PORT ?= 8000

install:
	cd backend && uv sync
	cd frontend && npm install

backend:
	cd backend && uv run uvicorn app.main:app --reload --port $(API_PORT)

frontend:
	cd frontend && VITE_API_PORT=$(API_PORT) npm run dev

dev:
	@echo "Starting Strava Pulse API (http://localhost:$(API_PORT)/docs) and frontend (http://localhost:5173)..."
	@trap 'kill 0' INT TERM; \
		(cd backend && uv run uvicorn app.main:app --reload --port $(API_PORT)) & \
		(cd frontend && VITE_API_PORT=$(API_PORT) npm run dev) & \
		wait

test:
	cd backend && uv run pytest

lint:
	cd backend && uv run ruff check . && uv run ruff format --check .

typecheck:
	cd frontend && npm run typecheck

build:
	cd frontend && npm run build
