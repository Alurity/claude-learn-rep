# claude-learn-rep

- `frontend/`: Angular app (http://localhost:4200)
- `backend/`: Node.js + Express API in TypeScript (http://localhost:3000)

Requires Node.js 22.22.3+, 24.15+ or 26+.

```bash
npm install     # installs both workspaces
npm run dev     # runs backend and frontend with reload
npm test        # runs all tests
npm run build   # builds both into their dist/ folders
```

## AI chat

The chat answers come from an AI model on [Groq](https://console.groq.com/). Create `backend/.env` with the line `GROQ_API_KEY=<your key>` and restart `npm run dev`.
Git ignores `.env`, and the key stays on the backend.

## Development

In development, the Angular dev server proxies `/api` to the backend (`frontend/proxy.conf.json`).
If you change the backend's `PORT`, update the proxy target too.

Add a dependency to one side with `npm install <package> -w frontend` (or `-w backend`).

## Git hooks

`npm install` turns on the hooks in `.githooks/`. Before each commit, `pre-commit` type-checks and tests the side you changed (`frontend/`, `backend/` or both).
