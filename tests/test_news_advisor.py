import asyncio

import httpx

from core import config, db
from modules.news_advisor import feed


def test_rss_parse_and_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    db.init()
    xml = "<rss><channel><item><title>真实新闻</title><link>https://example.com/a</link><pubDate>today</pubDate></item></channel></rss>"

    def handler(request):
        return httpx.Response(200, text=xml)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await feed(refresh=True, client=client)

    result = asyncio.run(run())
    assert result["items"][0]["title"] == "真实新闻"
    assert result["items"][0]["url"] == "https://example.com/a"
