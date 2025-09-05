# GPYou Network Website

This repo contains the marketing and documentation site for the GPYou Network. It is built with [Next.js](https://nextjs.org/) and [Tailwind CSS](https://tailwindcss.com/).

## Getting Started

Install dependencies and launch the development server:

```bash
npm install
npm run dev
```

The site will be available at [http://localhost:3000](http://localhost:3000).

## Scripts

- `npm run dev` – start the development server
- `npm run build` – create a production build
- `npm start` – run the production build locally
- `npm run lint` – lint the codebase with ESLint
- `npm run typecheck` – run the TypeScript compiler
- `npm test` – execute unit tests

## Contributing

Pull requests are welcome! Please run `npm run lint`, `npm run typecheck`, and `npm test` before submitting.

## Security

TOTP setup codes are rendered with a client-side QR generator using the [`qrcode`](https://www.npmjs.com/package/qrcode) library. This ensures the `otpauth://` URI stays within the application and is never sent to third-party services.
