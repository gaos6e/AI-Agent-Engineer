# Supabase learning progress

This directory is the reproducible local backend for optional account progress.
It uses the locked `supabase` CLI from `.website/package.json`; no hosted project
is linked and no cloud migration or function deployment is performed locally.

## Local verification

From the repository root in PowerShell 7:

```powershell
& .website\node_modules\.bin\supabase.cmd start
& .website\node_modules\.bin\supabase.cmd db reset
```

`supabase status -o env` provides local-only keys for
`.website/tests/supabase.integration.mjs`. Do not print or persist the service
role value. The CI workflow captures those values in process memory, runs
`npm run test:supabase`, and then stops the stack. Mailpit is available only on
the local port declared in `config.toml`; it never sends mail externally.

## Hosted boundary

Before production can be enabled, the maintainer must explicitly approve and
then perform these external steps:

1. Create one Supabase Free project without paid add-ons and apply the checked-in migration.
2. In Authentication > Sign In / Providers, disable the Email provider and verify a direct email OTP request returns `otp_disabled`. Keep GitHub enabled; hiding the website form is not the backend control.
3. Deploy `functions/delete-account`; keep its service-role key only in the function runtime.
4. Create a GitHub OAuth App whose callback is `https://<project-ref>.supabase.co/auth/v1/callback`, then store its client ID and secret in Supabase Auth.
5. Allow only `https://gaos6e.github.io/AI-Agent-Engineer/zh-CN/` and `/en/` as production redirect URLs.
6. Set GitHub repository variables `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY`. The deployment workflow fixes `PUBLIC_MAGIC_LINK_ENABLED` to `false`.

Public course reading works without those variables. Supabase Free can pause a
low-activity project and does not provide a paid SLA or automatic backup
guarantee. Production email must remain disabled in hosted Auth as well as in
the website until an appropriate sending domain and SMTP service exist. See
`ROLLBACK.md` before any destructive schema rollback.
