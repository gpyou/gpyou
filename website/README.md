# GPYou web app

[GPYou Network](../README.md) · [Trace a chat request](../docs/inference.md) · [Local services](../DEVELOPMENT.md)

The Next.js app lets a user have a conversation with a model running on another machine. The same gateway powers the API playground. The app also includes provider and billing dashboards, Studio, product pages and developer documentation.

| Page | How it uses the backend |
| --- | --- |
| [Chat](app/chat/page.tsx) | Builds context from a thread, selects a model, displays text as it arrives and saves the assistant reply. |
| [Playground](app/(marketing)/playground/page.tsx) | Sends a completion and can use the job ID to check progress. |
| [Admin](app/(admin)/admin/page.tsx) | Configures development endpoints, checks gateway health, lists models and displays project usage. |
| [Studio](app/studio/page.tsx) | Provides the entry point for image and video workflows. |

## Start the website

The [simulated network](../DEVELOPMENT.md#simulated-network) already runs the website. For a separate development server use Node.js 20 and npm from this directory.

```bash
npm ci
npm run dev
```

The UI opens at [localhost:3000](http://localhost:3000). Starting Next.js alone does not start a model. Use [the gateway setup](../DEVELOPMENT.md#single-server-development) for a model and [the scheduled stream guide](../docs/inference.md#verify-a-scheduled-stream) for incremental chat.

## Inspect a conversation

1. Open [Admin](http://localhost:3000/admin) in development. Set **Gateway base URL** to `http://localhost:8787` and enter a disposable **Project API key (Bearer)**. Click **Save** and **List models**. Settings persist in browser storage for that origin.
2. Open [Chat](http://localhost:3000/chat), choose **New chat** and select a concrete model. Use the [synthetic merchant notes](../docs/examples/merchant-follow-up.md) for a prompt.
3. In the browser network panel, look for the user-message write, the completion request and the assistant-message write. Reopen the thread to verify the saved reply. On a longer streamed answer, **Stop** aborts the fetch and the client removes its temporary bubble.
4. If the selected Auto model is unavailable, the client can retry once with a concrete model and a buffered response. Check the actual requests before comparing latency across runs.

The browser merges model IDs from `/v1/models` with live entries from `/v1/pricing/models`. The [chat routes](../gateway/crates/api-gateway/src/routes/chat_ui.rs) scope history and search to a project. Use synthetic prompts and a dedicated development profile.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run build` | Build the Next.js app with Turbopack |
| `npm start` | Serve the built app on port 3009 |
| `npm run lint` | Run the configured lint script |
| `npm run typecheck` | Check TypeScript without emitting files |
| `npm test` | Run Node tests and the documentation pricing check |
| `npm run test:e2e` | Run the Playwright suite |

Before contributing, run lint, type checks and tests. See [package.json](package.json) for script definitions.

## Account setup

The browser renders TOTP setup codes locally with `qrcode` so the setup URI stays inside the app.
