# Security

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private report instead: the **Security** tab
of this repository, then **Report a vulnerability**. You should get a reply within a week.

## What this app does with your data

- It is a static site. There is no account, no server of ours and no tracking.
- Your designs, progress and SQL drafts stay in your browser's local storage.
- SQL runs in your browser (DuckDB compiled to WebAssembly) on built-in practice data. Nothing is uploaded.
- An AI key is optional. If you add one, it is encrypted in your browser and sent only to the AI provider you chose.
- The published site sets a Content Security Policy that only allows its own scripts, WebAssembly and workers.

## Supported versions

Only the latest version on `main`, which is what the public site runs.
