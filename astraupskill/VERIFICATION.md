# Verification

The final backend suite passed nine tests in one Vitest/Supertest harness, and the existing frontend suite passed one test: ten total. Prisma validation and client generation, backend typecheck/lint/build, and frontend typecheck/build all completed with exit code zero. Astra inspected the terminal records, source/test modification times, exact snapshot hashes and the full baseline diff before delivery. No executable edit followed those checks.

## Repeat from the delivered project

This repository uses npm workspaces and a root lockfile. Run these commands from the project root. The database URL below is a synthetic local address used only for schema validation and client generation; neither operation opens a database or applies a migration. Preserve any previous setting.

```powershell
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Install failed' }
Set-Location backend
$previousDatabaseUrl = $env:DATABASE_URL
try {
  $env:DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/lightweight_crm_test?schema=public'
  npm exec prisma validate
  if ($LASTEXITCODE -ne 0) { throw 'Schema validation failed' }
  npm run prisma:generate
  if ($LASTEXITCODE -ne 0) { throw 'Client generation failed' }
} finally {
  $env:DATABASE_URL = $previousDatabaseUrl
}
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'Backend typecheck failed' }
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Backend lint failed' }
npm test -- --reporter=dot
if ($LASTEXITCODE -ne 0) { throw 'Backend tests failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }
Set-Location ../frontend
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'Frontend typecheck failed' }
npm test -- --run
if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
Set-Location ..
```

The installed versions include Prisma 5.22, Vitest 2.1.9 and Vite 6.4.2. See [aggregate results](evidence/results.json), [backend test log](evidence/backend-test-01.log), [frontend test log](evidence/frontend-test-01.log), [backend build record](evidence/backend-build-01.json), [frontend build record](evidence/frontend-build-01.json), and [Prisma validation](evidence/backend-prisma-validate-01.json). The evidence directory also includes each other check's exact JSON command record and unedited log. Absolute paths in those records identify the isolated review workspace; the portable commands above work in the delivered folder.

## Meaning and limits

The backend imports the actual Express application and uses Supertest's temporary loopback listeners. Prisma is replaced at its imported module with a hoisted mock; password hashing and JWT operations remain real. Nine tests cover health, rejected public privileges, fixed service role, public projection, duplicate error classification, malformed input and tokens, login credentials, refresh record checks, logout scope and safe unexpected failures. A passing mock cannot prove PostgreSQL constraints, durability or multi-process races. No production server, account or browser login was exercised.

Five snapshots preserve the exact original app, test, routes, schema and service files. The new course distinguishes implemented behavior from suggested practice extensions. Refresh storage still uses the existing fixed seven-day expiry even when JWT expiry is configured differently. Refresh rotation and access-token revocation are not implemented. The frontend remains an authentication shell; the schema's future CRM entities do not imply implemented CRUD routes.
