"""Checks for the built frontend shell and its HTTP caching contract."""

import json
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app

ROOT = Path(__file__).resolve().parents[1]


def _manifest() -> dict:
    return json.loads((ROOT / "static" / "dist" / "manifest.json").read_text(encoding="utf-8"))


def test_built_assets_and_index_are_consistent():
    manifest = _manifest()
    index_html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
    sw_js = (ROOT / "static" / "sw.js").read_text(encoding="utf-8")

    assert manifest["css"] in index_html
    assert manifest["app"] in index_html
    assert manifest["buildId"] in index_html
    assert "__APP_" not in index_html
    assert "__BUILD_ID__" not in index_html
    assert "__SHELL_ASSETS_JSON__" not in sw_js
    assert "mylofi-shell-${BUILD_ID}" in sw_js
    assert "__BUILD_ID__" not in sw_js
    assert "admin-" not in sw_js
    assert "telegram-web-app.js" not in sw_js


@pytest.mark.asyncio
async def test_frontend_cache_headers_and_csp():
    manifest = _manifest()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        index_response = await client.get("/")
        assert index_response.status_code == 200
        assert index_response.headers["cache-control"] == "no-cache"
        csp = index_response.headers["content-security-policy"]
        assert "cdn.tailwindcss.com" not in csp
        assert "fonts.googleapis.com" not in csp
        assert "default-src 'self'" in csp
        assert "frame-ancestors 'none'" in csp

        for url in (manifest["css"], manifest["app"], manifest["admin"]):
            response = await client.get(url)
            assert response.status_code == 200, url
            assert response.headers["cache-control"] == "public, max-age=31536000, immutable"

        manifest_response = await client.get("/static/dist/manifest.json")
        assert manifest_response.status_code == 200
        assert manifest_response.headers["cache-control"] == "no-cache"

        sw_response = await client.get("/static/sw.js")
        assert sw_response.status_code == 200
        assert sw_response.headers["cache-control"] == "no-cache"
        assert sw_response.headers["service-worker-allowed"] == "/"

        index_html_response = await client.get("/static/index.html")
        assert index_html_response.status_code == 200
        assert index_html_response.headers["cache-control"] == "no-cache"

        pwa_manifest_response = await client.get("/static/manifest.json")
        assert pwa_manifest_response.status_code == 200
        assert pwa_manifest_response.headers["cache-control"] == "no-cache"
        assert pwa_manifest_response.json()["screenshots"]

        telegram_sdk_response = await client.get("/static/js/telegram-web-app.js")
        assert telegram_sdk_response.status_code == 200
        assert telegram_sdk_response.headers["cache-control"] == "no-cache"
