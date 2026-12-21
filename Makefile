.PHONY: test dev

test:
	cd backend && .venv/bin/python -m pytest tests -q

dev:
	(trap 'kill 0' INT; \
	  (cd backend && .venv/bin/python -m uvicorn app.main:app --reload --port 8000) & \
	  (cd frontend && npm run dev) & \
	  wait)
