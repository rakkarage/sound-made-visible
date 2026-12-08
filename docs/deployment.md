# Deployment / Local Run

## Local (recommended for this delivery)

Requirements: Node.js 18+ (Node 20+ recommended), npm.

```bash
npm install
npm run dev
```

Open the printed local URL (usually `http://localhost:5173`).

### Production build (local static preview)

```bash
npm run build
npm run preview
```

Open the printed preview URL (usually `http://localhost:4173`).

The production build is static (`dist/`) and can be served by any static file server.

## Static HTTPS hosting (when credentials are available)

The app is a static Vite build with relative asset paths (`base: './'`).

1. Build: `npm run build`
2. Deploy the `dist/` folder to any static HTTPS host:
   - **Netlify**: drag/drop `dist/` or connect repo; build command `npm run build`, publish dir `dist`.
   - **Vercel**: import project; framework Vite; output `dist`.
   - **Cloudflare Pages**: build command `npm run build`, output `dist`.
   - **GitHub Pages**: serve `dist/` (ensure HTTPS).

No server-side audio processing is required.

## Notes

- Microphone access requires a secure context (HTTPS or `localhost`) — localhost works for local testing.
- No audio is uploaded to any server.
