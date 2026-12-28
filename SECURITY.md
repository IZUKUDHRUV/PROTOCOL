# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub Security Advisories:

<https://github.com/CodevvVignesh/PROTOCOL/security/advisories/new>

Include a clear description, affected component, reproduction steps, expected behavior, and impact. Please do not publish an unresolved vulnerability or include real secrets in a report.

## Secret handling

Never commit API keys, OAuth credentials, access tokens, passwords, or populated `.env` files. Use server-side environment variables and rotate a credential immediately if it is exposed.

## Security expectations

- Validate uploaded file types, sizes, and content.
- Protect administrative routes and enforce the configured workspace authorization.
- Verify Shopify and other webhook signatures.
- Use HTTPS in production.
- Rate-limit expensive AI and upload operations.
- Avoid logging sensitive request bodies or credentials.
- Use persistent, access-controlled storage for production data.
