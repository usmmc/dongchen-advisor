"""自然语言记忆自动提取：把先生明确说出的长期信息写成候选记忆（带去重）。"""

from __future__ import annotations

import re
from typing import Any

from memory import store

MAX_NEW = 3
MAX_CONTENT = 60
OBJECT = r"[\u4e00-\u9fa5A-Za-z0-9]{1,12}"
SPLIT = re.compile(r"[，,。！？!?；;、\n\r]+")
TRAILING = "了的啊吧呢呀哦嘛哈"
STOP_OBJECTS = {
    "这个", "那个", "这些", "那些", "东西", "什么", "很多", "太多", "太", "很", "比较",
    "一点", "一些", "些", "它", "他", "她", "你", "我", "吗", "呢", "吧", "啊", "时候",
    "今天", "明天", "昨天", "现在", "最近", "平时", "一直", "已经", "开始", "都",
}
QUESTION_MARKERS = (
    "？", "?", "吗", "呢", "是不是", "还记得", "记不记得", "什么", "怎么", "为什么",
    "多少", "哪", "能不能", "可不可以", "好不好", "对不对", "有没有",
)
HEDGE_MARKERS = ("如果", "假如", "要是", "万一", "可能", "也许", "听说", "别人", "不是", "不想", "不打算")

# (正则, 分类, 重要度, 内容模板)
RULES = (
    (
        re.compile(
            rf"(?:我|俺|咱|本人)?(?:现在|最近|一直|平时|通常|都|已经|开始)?"
            rf"(不吃|不喝|不碰|不能吃|不能喝|戒掉|戒了|戒|忌口|忌)({OBJECT})"
        ),
        "taboo",
        5,
        "{0}{1}",
    ),
    (
        re.compile(rf"(?:我|俺|咱|本人)?对({OBJECT})(过敏)"),
        "taboo",
        5,
        "对{0}过敏",
    ),
    (
        re.compile(
            rf"(?:我|俺|咱|本人)?(?:平时|一直|最近|通常|都|比较|特别|最|挺|很)?"
            rf"(?<![不没别])(喜欢|爱吃|爱喝|偏好|偏爱|习惯|常喝|常吃|最爱)({OBJECT})"
        ),
        "preference",
        4,
        "{0}{1}",
    ),
    (
        re.compile(
            rf"(?:我|俺|咱|本人)?(?:现在|目前|一直|已经)?(住在|定居在|生活在|家在)({OBJECT})"
        ),
        "fact",
        3,
        "{0}{1}",
    ),
    (
        re.compile(rf"(?:我|俺|咱|本人)?(?:现在|目前|一直)?在({OBJECT}?)(工作|上班)"),
        "fact",
        3,
        "在{0}{1}",
    ),
)
DATE_RE = re.compile(
    r"(?:我|我妈|我爸|妈妈|爸爸|老婆|媳妇|老公|女儿|儿子|妹妹|弟弟|姐姐|哥哥|爷爷|奶奶|朋友|闺蜜|自己|本人)"
    r".{0,10}?(?:生日|纪念日)"
)
EVENT_RE = re.compile(
    r"(?:我|我们).{0,12}?(?:结婚|搬家|出差|考试|面试|体检|旅行|旅游|开庭|答辩|入职|离职)"
)
NEGATIVE_PREFERENCE = re.compile(r"(不喜欢|不爱吃|不爱喝|不想要|不习惯)")


def _norm(text: Any) -> str:
    return re.sub(r"[\s，,。！？!?；;、:：·\-—]", "", str(text or "")).lower()


def _is_question(text: str) -> bool:
    return any(marker in text for marker in QUESTION_MARKERS)


def _hedged(clause: str) -> bool:
    return any(marker in clause for marker in HEDGE_MARKERS)


def _clean_object(value: str) -> str:
    obj = str(value or "").strip().rstrip(TRAILING)
    if len(obj) < 1 or obj in STOP_OBJECTS or obj.isdigit():
        return ""
    return obj


def _candidates(clause: str) -> list[tuple[str, str, int]]:
    found: list[tuple[str, str, int]] = []
    for pattern, category, importance, template in RULES:
        if category == "preference" and NEGATIVE_PREFERENCE.search(clause):
            continue
        match = pattern.search(clause)
        if not match:
            continue
        groups = match.groups()
        if category == "taboo" and template == "对{0}过敏":
            obj = _clean_object(groups[0])
            if not obj:
                continue
            found.append((category, f"对{obj}过敏", importance))
            continue
        if category == "fact" and template == "在{0}{1}":
            obj = _clean_object(groups[0])
            if not obj:
                continue
            found.append((category, f"在{obj}{groups[1]}", importance))
            continue
        verb, raw_obj = groups[0], groups[1]
        obj = _clean_object(raw_obj)
        if not obj:
            continue
        found.append((category, template.format(verb, obj), importance))
    if DATE_RE.search(clause):
        found.append(("date", clause[:MAX_CONTENT], 5))
    elif EVENT_RE.search(clause):
        found.append(("event", clause[:MAX_CONTENT], 3))
    return found


def _duplicate(category: str, content: str, existing: list[dict[str, Any]]) -> bool:
    needle = _norm(content)
    if not needle:
        return True
    for item in existing:
        if item.get("category") != category:
            continue
        other = _norm(item.get("content"))
        if not other:
            continue
        if needle == other or needle in other or other in needle:
            return True
    return False


def extract_and_store(message: str, limit: int = MAX_NEW) -> list[dict[str, Any]]:
    """从一句用户消息里抽取长期信息并写入记忆库；失败或重复都静默跳过。"""
    text = str(message or "").strip()
    if not text or _is_question(text):
        return []
    existing = store.list_memories()
    seen = {_norm(item.get("content")) for item in existing}
    created: list[dict[str, Any]] = []
    for clause in SPLIT.split(text):
        clause = clause.strip()
        if not clause or _hedged(clause):
            continue
        for category, content, importance in _candidates(clause):
            if len(created) >= max(1, limit):
                return created
            content = content.strip()[:MAX_CONTENT]
            if len(content) < 2 or _norm(content) in seen:
                continue
            if _duplicate(category, content, existing):
                continue
            item = store.create_memory(
                {
                    "category": category,
                    "content": content,
                    "tags": ["auto"],
                    "importance": importance,
                    "source": "auto",
                }
            )
            created.append(item)
            existing.append(item)
            seen.add(_norm(content))
    return created
