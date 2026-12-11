# AimFly Pro — secure launch starter

This is a deployable Node.js/PostgreSQL starter, not a fully launched or independently audited production service.

## Features
- Account registration/login with bcrypt password hashing
- PostgreSQL-backed users, payment requests and sessions
- Two free basic template generations per account
- NPR 499 / 30-day Premium subscription
- Owner-only admin payment approval/rejection
- Personal eSewa QR displayed; payments are manually verified
- Basic security headers, rate limiting, secure production cookies and origin checks

## Important limitations
- Content generation is template-based. No live AI provider is connected.
- Personal eSewa QR payments cannot be automatically verified by this app.
- Admin must compare the transaction in their eSewa app before approving.
- This is a starter requiring deployment configuration, HTTPS, testing, backups, and a security review before accepting public paid subscriptions.
- Do not claim automatic activation or live AI until those integrations are implemented.
- Keep repository private while the personal QR is present. Never commit `.env` or credentials.

## Required hosting environment variables
See `.env.example`. Use a managed PostgreSQL database and set `DATABASE_URL`, `SESSION_SECRET` (32+ random characters), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `APP_BASE_URL`, `NODE_ENV=production`.

## Deploy
1. Push this project to a private GitHub repository.
2. Create a managed PostgreSQL database with your hosting provider.
3. Create a Node web service from the repository.
4. Build command: `npm install`; start command: `npm start`.
5. Set all environment variables in the hosting dashboard. Do not upload `.env`.
6. Configure HTTPS and set `APP_BASE_URL` to the exact public origin.
7. Test registration, login, generation limit, payment request, admin approval and Premium expiry before inviting customers.

## Owner access
The first admin account is created/updated from `ADMIN_EMAIL` and `ADMIN_PASSWORD` at server startup. Keep these credentials secret. Change the password by updating the environment variable and redeploying.

## Payment workflow
Customer submits a transaction reference. Owner checks the payment independently in eSewa and approves/rejects it in the admin dashboard. Approval grants 30 days from the later of now or the existing Premium expiry.

## Security notes
This starter uses PostgreSQL-backed sessions, HTTP-only cookies, bcrypt, Helmet, rate limiting and parameterized SQL. It has not undergone a professional penetration test or legal/payment compliance review. Add email verification, password reset, monitoring, backups, CSRF tokens and stronger payment reconciliation before scaling.
