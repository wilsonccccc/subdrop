# Security Policy

[English](SECURITY.md) | [한국어](SECURITY.ko.md)

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories at `https://github.com/woocheol33/subdrop/security/advisories/new`. Do not open public issues for security vulnerabilities.

## Security Design

- Server binds to `127.0.0.1` only by default.
- Host header allowlist (`127.0.0.1`, `localhost`, `[::1]` on the bound port) rejects DNS rebinding with HTTP `421`.
- Per-install random token (`~/.subdrop/token`, mode `0600`) required on `/api/*` endpoints.
- Non-GET requests require `application/json` or `multipart/form-data` and same-origin `Origin`.
- Executable and local model paths are read strictly from environment variables, never from HTTP.
- Stored API keys are saved locally (`~/.subdrop/ai-config.json`, mode `0600`), automatically cleared whenever a provider `baseUrl` changes, and never sent to caller-supplied `baseUrl` values.
