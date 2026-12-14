.PHONY: install backend frontend dev build typecheck

install:
	cd backend && npm install
	cd frontend && npm install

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
