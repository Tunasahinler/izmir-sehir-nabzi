import json
from pathlib import Path

import pytest

from nabiz.db import get_connection

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture
def conn():
    """A real database connection; everything a test writes is rolled back at the end."""
    with get_connection() as connection:
        with connection.transaction(force_rollback=True):
            yield connection
