# Database migrations

The console's schema is `console/server/db/schema.ts`. The migrations are in
`console/server/db/migrations/`, listed in `meta/_journal.json` (FADR-08).

## Change the schema

Run in `console/`, with `DATABASE_URL` set:

1. Edit `server/db/schema.ts`.
2. `bun run db:generate` writes the next `00NN_*.sql`, its snapshot and the journal entry.
3. Read the SQL, then `bun run db:migrate`.

Never edit a committed migration.

## What `db:generate` does not see

Migrations 0001–0010 were written by hand, so the database holds things `schema.ts` does not declare:

- **`CHECK` constraints** behind the `text(…, { enum })` columns. Adding a value to an enum list
  generates nothing, and the database still rejects the value.
- **Some indexes and the `REVOKE` statements.**
- **Other constraint names.** The database has `…_key` and `…_fkey` where drizzle expects `…_unique`
  and `…_fk`, so a generated `DROP CONSTRAINT` can fail.

For these, run `bun run db:generate --custom --name=<what>` and write the SQL in the new, empty file.

## A database created before the journal

`db:migrate` fails on it (exit 1, often without a message) and changes nothing. Mark the migrations
it already has, once. `N` is the number of the last one applied (10 for all of 0001–0010):

```bash
docker compose exec postgres psql -U factory -d factory -v ON_ERROR_STOP=1 -c "CREATE SCHEMA IF NOT EXISTS drizzle; CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint); INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('baseline', 1796601600000 + N);"
```

Then run `bun run db:migrate`. Too high an `N` skips migrations for good, so check the tables first.
A throwaway dev database can instead be reset with `docker compose down -v`, which deletes all its data.
