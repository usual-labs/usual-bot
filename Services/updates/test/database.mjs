/** The service's database in memory, made by `schema.sql`: as much of D1 as the service uses, on Node's own SQLite. */
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export function database() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const statement = (sql, values = []) => ({
    bind: (...given) => statement(sql, given),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => void sqlite.prepare(sql).run(...values)
  })
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      for (const each of statements) await each.run()
    },
    rows: (table) => sqlite.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row }))
  }
}
