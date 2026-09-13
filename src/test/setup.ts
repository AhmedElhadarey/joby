// Tests never touch a real provider or a real database. Anything that tries to
// is a bug in the test, and this makes it fail loudly rather than silently
// reaching the network. (Vitest sets NODE_ENV=test itself.)
process.env.AI_PROVIDER = "fixture";
process.env.DATABASE_URL ??=
  "postgresql://jobhunter:jobhunter@127.0.0.1:5433/jobhunter";
