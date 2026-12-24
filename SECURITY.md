# Security

## Supported versions

Only the current `main` branch is supported. There is no tagged release yet.

## Local server

Open BoxSpec runs on your computer.

- The canvas server listens only on `127.0.0.1`. Other machines cannot connect to it.
- The page is served from that local server. Scripts, styles, images, fonts and API calls stay on the same origin. The page fetches nothing from the internet.
- API calls need the session token shown in the page address. Requests from another origin, or for another host, are refused.
- The diagram file stays on disk. The server does not send it to a remote service.

These limits are covered by the canvas security tests in `tests/canvas/security.test.ts`.

## Reporting a vulnerability

Please report security issues with [GitHub private vulnerability reporting](https://github.com/samuhs/boxspec/security/advisories/new) on this repository. Do not open a public issue for a vulnerability.

Include what you found, how to reproduce it, and the impact you expect. You will get a reply on the advisory.

If private reporting is unavailable, say so in a GitHub issue without including exploit details, and ask the maintainer for a private channel.
