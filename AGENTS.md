# Repository Guidelines

## Project Structure & Module Organization

This repository will host a public photo gallery and a protected administration area. It is currently an initial scaffold. As implementation begins, keep public pages, admin features, and Cloudflare integrations separated:

- `src/` - application code and shared UI.
- `src/pages/` or `app/` - intro, galleries, topics, and admin routes.
- `src/lib/` - D1 queries, R2 access, authentication, and validation.
- `public/` - static assets that do not belong in R2.
- `tests/` - tests mirroring application modules.
- `migrations/` - versioned D1 schema migrations.

Store original photos and generated variants in R2; keep photo metadata, gallery topics, ordering, and captions in D1. Do not commit uploaded photos or secrets.

## Build, Test, and Development Commands

No package manager or build tooling is configured yet. When scaffolding, expose standard `package.json` scripts and document them in `README.md`:

- `npm run dev` - start the local app and Cloudflare environment.
- `npm test` - run automated tests.
- `npm run lint` - check formatting and static analysis.
- `npm run build` - create a production build.
- `npx wrangler d1 migrations apply <database> --local` - apply local migrations.

## Coding Style & Naming Conventions

Use two-space indentation for JavaScript, TypeScript, JSON, CSS, and Markdown. Prefer TypeScript. Name components in `PascalCase`, functions and variables in `camelCase`, and route files in `kebab-case`. Keep storage and database operations behind focused service modules. Configure ESLint and Prettier during scaffolding and run them before submission.

## Testing Guidelines

Test metadata validation, gallery grouping, authorization, and D1/R2 adapters. Add integration tests for admin upload/deletion and public browsing. Name tests `*.test.ts` or `*.spec.ts`. Bug fixes should include regression tests; tests must not require production Cloudflare resources.

## Security & Configuration

Public visitors may only read published galleries. Upload, deletion, and metadata changes require authenticated admin access and server-side authorization. Store credentials in local environment files or Cloudflare secrets, never Git. Validate upload type and size, sanitize metadata, and coordinate deletion of R2 objects and D1 records.

## Commit & Pull Request Guidelines

The history currently contains only `Initial commit`, so no established convention exists. Use short, imperative subjects such as `Add gallery topic navigation`. Pull requests should explain behavior and data-model changes, list verification performed, link relevant issues, and include screenshots for visible UI changes. Call out new D1 migrations, R2 bindings, environment variables, and deployment steps.
