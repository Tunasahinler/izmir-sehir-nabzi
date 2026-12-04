"""Reading DATABASE_URL (nabiz/db.py). No database needed."""
import pytest

from nabiz.db import database_url

URL = "postgresql://user:secret@example.com/db?sslmode=require&channel_binding=require"


@pytest.mark.parametrize("pasted", [
    URL,
    URL + "\n",            # copied with the line break at the end
    URL + "\r\n",          # the same on Windows
    f"  {URL}  ",
    f"'{URL}'",            # copied with the quotes from .env
    f'"{URL}"\n',
])
def test_pasted_url_is_cleaned(monkeypatch, pasted):
    monkeypatch.setenv("DATABASE_URL", pasted)
    assert database_url() == URL


@pytest.mark.parametrize("empty", ["", "   ", "\n", "''"])
def test_empty_value_means_local_database(monkeypatch, empty):
    monkeypatch.setenv("DATABASE_URL", empty)
    assert database_url() is None
