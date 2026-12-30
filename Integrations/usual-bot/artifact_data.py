"""An artifact's data: SQL on one SQLite file, which the page, its Bot and the Bot's routines share.

The page and the Bot write whatever SQL they like, so what keeps it in its own file is here. ``ATTACH``
opens any file the gateway can, and ``VACUUM INTO`` writes one, so SQLite asks ``_guard`` about every
statement, and both are refused with extensions and all but a few pragmas. A statement has a time limit
and the file a size.
"""

from __future__ import annotations

import base64
import json
import math
import re
import sqlite3
import time
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import NamedTuple

# What an artifact's data may take on the gateway's disk.
MAX_BYTES = 100 * 1024 * 1024
# One value, and one statement with its text.
_MAX_VALUE, _MAX_SQL = 8 * 1024 * 1024, 1024 * 1024
_PAGE_SIZE = 4096
_PRAGMAS = {"table_info", "table_xinfo", "table_list", "index_list", "index_info", "index_xinfo",
            "foreign_key_list", "foreign_keys", "user_version"}
_VIRTUAL_TABLES = {"fts5", "rtree"}
_FUNCTIONS = {"load_extension", "fts3_tokenizer"}
_VTABLE = getattr(sqlite3, "SQLITE_CREATE_VTABLE", 29)
_FUNCTION = getattr(sqlite3, "SQLITE_FUNCTION", 31)
_COMMENTS = re.compile(r"(?:\s|--[^\n]*(?:\n|$)|/\*.*?\*/)*", re.DOTALL)


class Refused(Exception):
    """Why something wasn't done, in words for the Bot or the page that asked."""


class Limits(NamedTuple):
    seconds: float
    rows: int
    characters: int
    # Past them: the rows so far and `more`, or a refusal. A page given half its rows would show them as all.
    cut: bool


PAGE = Limits(seconds=5.0, rows=5000, characters=4_000_000, cut=False)
BOT = Limits(seconds=20.0, rows=200, characters=40_000, cut=True)


def _guard(refused: list[str]):
    def allowed(action, first, second, _database, _trigger) -> int:
        what = None
        if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
            # VACUUM attaches a file of its own, with no name or the one after INTO.
            what = "VACUUM or ATTACH"
        elif action == sqlite3.SQLITE_PRAGMA and str(first).lower() not in _PRAGMAS:
            what = f"PRAGMA {first}"
        elif action == _VTABLE and str(second).lower() not in _VIRTUAL_TABLES:
            what = f"The virtual table module {second}"
        elif action == _FUNCTION and str(second).lower() in _FUNCTIONS:
            what = f"{second}()"
        if what is None:
            return sqlite3.SQLITE_OK
        refused.append(what)
        return sqlite3.SQLITE_DENY

    return allowed


def _connect(database: Path, limits: Limits, write: bool, refused: list[str]) -> sqlite3.Connection:
    connection = sqlite3.connect(str(database), timeout=limits.seconds, isolation_level=None)
    # Before the guard: the limits are ours to set, and a statement can't lift them.
    connection.execute(f"PRAGMA max_page_count = {MAX_BYTES // _PAGE_SIZE}")
    if not write:
        connection.execute("PRAGMA query_only = ON")
    if hasattr(connection, "setlimit"):  # Python 3.11
        connection.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, _MAX_VALUE)
        connection.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH, _MAX_SQL)
        connection.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
    deadline = time.monotonic() + limits.seconds
    connection.set_progress_handler(lambda: time.monotonic() > deadline, 10_000)
    connection.set_authorizer(_guard(refused))
    return connection


def _value(value):
    """A cell as JSON has it: bytes as base64, and no NaN, which JSON doesn't have."""
    if isinstance(value, bytes):
        return base64.b64encode(value).decode()
    return None if isinstance(value, float) and not math.isfinite(value) else value


def _parameters(given) -> Sequence | dict:
    """What a page or Bot passes for the ``?``s. A list or an object becomes its JSON, which SQLite reads."""
    def one(value):
        return json.dumps(value, ensure_ascii=False) if isinstance(value, (list, dict)) else value

    if given is None:
        return ()
    if isinstance(given, dict):
        return {str(key): one(value) for key, value in given.items()}
    if isinstance(given, (list, tuple)):
        return [one(value) for value in given]
    raise Refused("params has to be a list, one value for each ? in the SQL.")


def _answer(connection: sqlite3.Connection, sql: str, parameters, limits: Limits) -> dict:
    before = connection.total_changes
    cursor = connection.execute(sql, _parameters(parameters))
    rows, characters, more = [], 0, False
    for row in cursor if cursor.description else ():
        values = [_value(value) for value in row]
        characters += sum(len(value) if isinstance(value, str) else 8 for value in values)
        if len(rows) >= limits.rows or characters > limits.characters:
            if not limits.cut:
                raise Refused(f"That's more than {limits.rows} rows or {limits.characters} characters. Add a LIMIT, or ask for fewer columns.")
            more = True
            break
        rows.append(values)
    answer = {"columns": [column[0] for column in cursor.description or ()], "rows": rows,
              "changes": connection.total_changes - before, "last_id": cursor.lastrowid or None}
    cursor.close()
    return answer | ({"more": True} if more else {})


def run(database: Path, statements: Iterable[tuple[str, object]], limits: Limits, write: bool) -> list[dict]:
    """Runs them in order and answers each. Writes are all kept or none of them."""
    refused: list[str] = []
    connection = None
    try:
        connection = _connect(database, limits, write, refused)
        if not write:
            return [_answer(connection, sql, parameters, limits) for sql, parameters in statements]
        connection.execute("BEGIN IMMEDIATE")
        try:
            answers = [_answer(connection, sql, parameters, limits) for sql, parameters in statements]
            connection.execute("COMMIT")
            return answers
        except BaseException:
            if connection.in_transaction:
                connection.set_progress_handler(None, 0)
                connection.execute("ROLLBACK")
            raise
    except (sqlite3.Error, sqlite3.Warning, OverflowError, ValueError, TypeError) as error:
        raise Refused(_reason(error, refused, limits)) from None
    finally:
        if connection is not None:
            connection.close()


def _reason(error: Exception, refused: list[str], limits: Limits) -> str:
    said = str(error)
    if refused:
        return f"{refused[0]} isn't allowed: an artifact's data stays in its own file."
    if said == "interrupted":
        return f"That took longer than {limits.seconds:g} seconds, so it was stopped."
    if "locked" in said:
        return "Something else is writing this data now. Try again."
    if "readonly" in said:
        return "This only reads. Use artifact.run to change something."
    if "full" in said:
        return f"An artifact's data can take {MAX_BYTES // 1024 // 1024} MB, and this would be more."
    return said


def split(sql: str) -> list[str]:
    """The statements in ``sql``. The words that open and close a transaction are left out: ``run`` is one."""
    if len(sql) > _MAX_SQL:
        raise Refused("That's more than a megabyte of SQL. Send it in parts.")
    parts, start, end = [], 0, sql.find(";")
    while end >= 0:
        if sqlite3.complete_statement(sql[start:end + 1]):
            parts.append(sql[start:end + 1])
            start = end + 1
        end = sql.find(";", end + 1)
    bare = [part[_COMMENTS.match(part).end():].strip(" \t\r\n;") for part in (*parts, sql[start:])]
    return [part for part in bare if part and part.split(None, 1)[0].upper() not in ("BEGIN", "COMMIT", "END")]


def revision(database: Path) -> str:
    """Another one after every write, whoever made it, the ``sqlite3`` command included: SQLite counts them
    in the file's header. In WAL mode, which a Bot can turn on from outside, it only grows the log."""
    try:
        with open(database, "rb") as file:
            file.seek(24)
            count = int.from_bytes(file.read(4), "big")
    except OSError:
        return "0"
    try:
        log = Path(f"{database}-wal").stat()
    except OSError:
        return str(count)
    return f"{count}.{log.st_size}.{log.st_mtime_ns}"


def tables(database: Path) -> list[dict]:
    """Each table with the SQL that made it and how many rows it has, for a Bot that comes back to it."""
    made = run(database, [("SELECT name, sql FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name", None)], BOT, write=False)
    found = []
    for name, sql in made[0]["rows"][:40]:
        quoted = '"' + str(name).replace('"', '""') + '"'
        try:
            rows = run(database, [(f"SELECT count(*) FROM {quoted}", None)], BOT, write=False)[0]["rows"][0][0]
        except Refused:
            rows = None
        found.append({"name": name, "sql": sql, "rows": rows})
    return found
