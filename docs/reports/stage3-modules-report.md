# 阶段 3 模块验收报告

## 做了什么

- 新增 `modules/life_advisor.py`：生活推荐、画像忌口过滤、昆明默认城市、高德 Key 可选接入；无 Key 或失败时返回免 Key `fallback` 卡片。
- 新增 `modules/shopping_advisor.py`：购物、酒店、票务、餐饮三档对比卡片与平台搜索链接，固定安全免责声明，不执行下单或支付。
- 新增 `modules/news_advisor.py`：RSS 订阅 CRUD、并发抓取、单源 5 秒超时、10 分钟缓存、断网旧缓存 `stale` 标记，并提供简报 Top 3。
- 新增 `modules/health.py`：喝水、运动、睡眠、拉伸打卡、撤销及 7 日统计，数据只写本地 SQLite。
- 更新 `core/main.py`、`voice/chat.py`、`core/db.py` 与 API 契约；`food/news/health` 意图现在会分派并返回结构化 `cards`。

## 怎么验证

- `python -m ruff check core modules voice`：通过。
- `.\.venv\Scripts\python.exe -m pytest -q`：39 passed，阶段 2 回归与新增模块测试全部通过。
- 新增测试覆盖免 Key 降级、画像忌口、地图超时、购物链接、RSS 真实标题与 URL、健康打卡撤销及汇总。

## 遗留问题

- 配置 `AMAP_API_KEY` 可启用高德真实 POI；未配置时系统保持免 Key 降级，不阻塞使用。
- 本机缺少全局 `pytest` 命令，使用项目 `.venv` 执行测试。
