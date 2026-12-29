import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from '../../functions/_lib/d1';

const directory = resolve(import.meta.dirname, '../../migrations');
export const migrationFiles = readdirSync(directory)
  .filter((name) => name.endsWith('.sql'))
  .sort();

export function applyMigrations(database: DatabaseSync, files = migrationFiles): void {
  for (const file of files) {
    database.exec(readFileSync(resolve(directory, file), 'utf8'));
  }
}

class SqliteStatement implements D1PreparedStatement {
  constructor(
    private readonly owner: SqliteD1,
    private readonly query: string,
    private readonly values: SQLInputValue[] = [],
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new SqliteStatement(this.owner, this.query, values as SQLInputValue[]);
  }

  async first<T>(): Promise<T | null> {
    return (await this.all<T>()).results[0] ?? null;
  }

  async all<T>(): Promise<D1Result<T>> {
    return this.execute<T>();
  }

  async run(): Promise<D1Result> {
    return this.execute();
  }

  execute<T = Record<string, unknown>>(): D1Result<T> {
    this.owner.queries += 1;
    const statement = this.owner.sqlite.prepare(this.query);
    return { success: true, results: statement.all(...this.values) as T[] };
  }
}

/** D1 nad skutečným SQLite se všemi migracemi, aby testy ověřovaly i samotné SQL. */
export class SqliteD1 implements D1Database {
  readonly sqlite = new DatabaseSync(':memory:');
  queries = 0;

  constructor() {
    this.sqlite.exec('PRAGMA foreign_keys = ON');
    applyMigrations(this.sqlite);
  }

  prepare(query: string): D1PreparedStatement {
    return new SqliteStatement(this, query);
  }

  async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((item) => (item as SqliteStatement).execute());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
}
