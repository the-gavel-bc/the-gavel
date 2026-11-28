// Browser specs assume the articles table holds only their own fixtures. The
// imported demo articles break several of them (counts, first-page positions,
// empty site settings), and the failures look unrelated to the change under
// test, so global setup stops with this message instead.
export function freshDatabaseProblem(demoArticles: number): string | null {
  if (demoArticles === 0) return null;
  return `This local database holds ${demoArticles} imported demo articles; browser specs expect a fresh one. Run \`pnpm test:db:clean\` (it resets the database), point the tests at a separate Supabase workdir (GAVEL_SUPABASE_API_PORT and GAVEL_DB_CONTAINER), or set GAVEL_ALLOW_DEMO_DATA=1 to run a spec you know does not depend on empty tables.`;
}
