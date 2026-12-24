from __future__ import annotations

from typing import Any
from urllib.parse import quote

PLATFORMS = {
    "goods": [("京东", "https://search.jd.com/Search?keyword={q}"), ("淘宝", "https://s.taobao.com/search?q={q}")],
    "hotel": [("携程", "https://hotels.ctrip.com/hotels/list?keyword={q}"), ("美团", "https://www.meituan.com/s/{q}/")],
    "ticket": [("12306", "https://www.12306.cn/index/view/infos/ticket.html"), ("携程", "https://trains.ctrip.com/TrainBooking/SearchTrain.aspx?from={q}")],
    "dining": [("美团", "https://www.meituan.com/s/{q}/"), ("淘宝", "https://s.taobao.com/search?q={q}")],
}


def advise(query: str, budget: float | None = None, scene: str | None = None) -> dict[str, Any]:
    scene = scene if scene in PLATFORMS else "goods"
    options = [
        {"name": f"{query} 实用款", "pros": "价格稳妥、选择多", "cons": "功能配置中等", "reference_price": f"{int(budget * .6) if budget else '100-300'} 元"},
        {"name": f"{query} 均衡款", "pros": "配置与口碑平衡", "cons": "需比较活动价", "reference_price": f"{int(budget * .85) if budget else '300-800'} 元"},
        {"name": f"{query} 进阶款", "pros": "体验和耐用性更好", "cons": "预算压力更高", "reference_price": f"{int(budget) if budget else '800-1500'} 元"},
    ]
    links = [{"platform": name, "url": template.format(q=quote(query))} for name, template in PLATFORMS[scene]]
    cards = [{**item, "search_links": links} for item in options]
    return {"scene": scene, "cards": cards, "disclaimer": "参考信息与链接直达，实时价格、房态与下单请以平台页面为准", "voice_summary": f"先生，围绕{query}我列了三档方案，先看均衡款，再到平台核对实时价格。"[:100]}
