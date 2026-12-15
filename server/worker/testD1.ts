/**
 * For tests: the part of D1's API the account code uses, over Node's own
 * SQLite, with the real migrations applied. D1 is SQLite, so the SQL is
 * tested as it runs, constraints and all.
 */
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync, type SQLInputValue} from 'node:sqlite';

const MIGRATIONS = join(import.meta.dirname, '../migrations');

class Statement {
  readonly #db: DatabaseSync;
  readonly #sql: string;
  readonly #args: SQLInputValue[];

  constructor(db: DatabaseSync, sql: string, args: SQLInputValue[] = []) {
    this.#db = db;
    this.#sql = sql;
    this.#args = args;
  }

  bind(...args: unknown[]): Statement {
    return new Statement(this.#db, this.#sql, args as SQLInputValue[]);
  }

  async first<T>(): Promise<T | null> {
    const row = this.#db.prepare(this.#sql).get(...this.#args);
    return (row as T | undefined) ?? null;
  }

  async all<T>(): Promise<{results: T[]}> {
    return {results: this.#db.prepare(this.#sql).all(...this.#args) as T[]};
  }

  async run(): Promise<{meta: {changes: number}}> {
    return this.runNow();
  }

  /** As D1 runs it in a batch: a query answers its rows. */
  runNow(): {results: unknown[]; meta: {changes: number}} {
    const statement = this.#db.prepare(this.#sql);
    if (/^\s*SELECT\b/i.test(this.#sql))
      return {results: statement.all(...this.#args), meta: {changes: 0}};
    const {changes} = statement.run(...this.#args);
    return {results: [], meta: {changes: Number(changes)}};
  }
}

export class TestD1 {
  readonly sqlite = new DatabaseSync(':memory:');

  constructor() {
    for (const file of readdirSync(MIGRATIONS).sort()) {
      if (file.endsWith('.sql'))
        this.sqlite.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
    }
  }

  prepare(sql: string): Statement {
    return new Statement(this.sqlite, sql);
  }

  /** All or nothing, as D1's batch is. */
  async batch(
    statements: Statement[],
  ): Promise<{results: unknown[]; meta: {changes: number}}[]> {
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map(s => s.runNow());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  /** As the Worker's code sees it. */
  get d1(): D1Database {
    return this as unknown as D1Database;
  }
}
