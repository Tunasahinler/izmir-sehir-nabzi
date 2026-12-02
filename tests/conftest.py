import json
from pathlib import Path

import pytest

from nabiz.db import database_url, get_connection

FIXTURES = Path(__file__).parent / "fixtures"

if database_url():
    # Tests roll back their changes, but they should still never touch the real cloud data.
    raise pytest.UsageError("DATABASE_URL is set: refusing to run tests against the cloud database.")


def load_fixture(name: str):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture
def conn():
    """A real database connection; everything a test writes is rolled back at the end."""
    with get_connection() as connection:
        with connection.transaction(force_rollback=True):
            yield connection


@pytest.fixture
def client(conn):
    """API client whose requests use the test's connection, so they see its (rolled back) data.

    TestClient is not used as a context manager, so the app's startup (the connection pool) never runs.
    """
    from fastapi.testclient import TestClient
    from nabiz.api import app, get_db

    app.dependency_overrides[get_db] = lambda: conn
    yield TestClient(app)
    app.dependency_overrides.clear()
