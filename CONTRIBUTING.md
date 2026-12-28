# Contributing

Thanks for helping improve Catalog Genius.

## Before you start

- Search existing issues and pull requests before opening a duplicate.
- Keep changes focused and avoid unrelated cleanup.
- Do not commit API keys, passwords, private customer data, or unlicensed media.

## Local development

```bash
cd catalog-genius
npm install
cp .env.example server/.env
npm run dev
```

Use the environment variables documented in `catalog-genius/.env.example`. Provide only credentials needed for the feature you are testing.

## Validation

Run the narrowest relevant checks while developing, then run the full checks before submitting:

```bash
cd catalog-genius
npm test
npm run build
```

Add or update focused tests for behavior changes. For UI changes, verify the relevant desktop and mobile layouts and both light and dark themes when applicable.

## Pull requests

Describe the problem, implementation, and test coverage. Include screenshots or recordings for user-facing changes. External integrations should include a clear explanation of credentials and any manual verification required.
