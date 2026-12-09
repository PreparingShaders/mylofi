"""Pins the v1 HTTP surface as a reviewable contract.

`app/api/v1/routes.py` was split into a package, and the split is only safe if
the URL space, the HTTP methods and the generated operation IDs stay identical.
This test compares the live OpenAPI document against `api_surface.json`, so a
refactor that drops, renames or re-methods an endpoint fails loudly instead of
breaking a client at runtime.

An intentional API change is a two-part commit: update the code and regenerate
the snapshot. To regenerate:

    .venv/bin/python - <<'PY'
    import json
    from pathlib import Path
    from app.main import app

    spec = app.openapi()
    operations = {
        path: {
            method: operation.get("operationId")
            for method, operation in item.items()
            if method in {"get", "post", "put", "patch", "delete", "options", "head"}
        }
        for path, item in spec["paths"].items()
    }
    Path("tests/api_surface.json").write_text(
        json.dumps(
            {
                "operations": dict(sorted(operations.items())),
                "schemas": sorted(spec.get("components", {}).get("schemas", {})),
            },
            indent=2,
            ensure_ascii=False,
            sort_keys=True,
        )
        + "\\n"
    )
    PY
"""

import json
from pathlib import Path

from app.main import app

SNAPSHOT_PATH = Path(__file__).with_name("api_surface.json")
HTTP_METHODS = {"get", "post", "put", "patch", "delete", "options", "head"}


def _current_surface() -> dict:
    spec = app.openapi()
    operations = {
        path: {
            method: operation.get("operationId")
            for method, operation in item.items()
            if method in HTTP_METHODS
        }
        for path, item in spec["paths"].items()
    }
    return {
        "operations": dict(sorted(operations.items())),
        "schemas": sorted(spec.get("components", {}).get("schemas", {})),
    }


def test_openapi_surface_matches_the_snapshot():
    expected = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
    actual = _current_surface()

    assert actual["operations"] == expected["operations"], (
        "The v1 operations changed. If that was intentional, regenerate "
        "tests/api_surface.json (see this module's docstring)."
    )
    assert actual["schemas"] == expected["schemas"], (
        "The v1 component schemas changed. If that was intentional, regenerate "
        "tests/api_surface.json (see this module's docstring)."
    )
