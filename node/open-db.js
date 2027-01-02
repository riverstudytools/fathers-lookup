'use strict';
/**
 * open-db.js — open fathers.sqlite read-only with Node's built-in SQLite (node:sqlite, Node 22.13 and later,
 * which is what Claude Desktop's own Node provides), else with better-sqlite3. The built-in one needs no
 * compiled add-on, so an .mcpb package runs on every platform. Both give prepare().get()/.all(), all that
 * fathers-queries.js uses.
 */
function openDb(file) {
  let sqlite = null;
  try { sqlite = require('node:sqlite'); } catch (e) { /* older Node: fall back below */ }
  if (sqlite && sqlite.DatabaseSync) {
    const db = new sqlite.DatabaseSync(file, { readOnly: true });
    db.engine = 'node:sqlite';
    return db;
  }
  let Database;
  try { Database = require('better-sqlite3'); } catch (e) {
    throw new Error('no SQLite available: use Node 22.13 or later (node:sqlite), or `npm install better-sqlite3`');
  }
  const db = new Database(file, { readonly: true, fileMustExist: true });
  db.engine = 'better-sqlite3';
  return db;
}

module.exports = { openDb };
