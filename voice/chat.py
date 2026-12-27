"""东辰陪聊对话引擎（Tier 1）：记忆注入、双版输出、意图钩子与优雅降级。

只调用 MiniMax 文本对话 API 与本地记忆库，绝不路由到任何 CLI。
"""

from __future__ import annotations

import json
import re
import sqlite3
from contextlib import suppress
from datetime import datetime, timedelta
from typing import Any

import httpx
from pydantic import BaseModel, Field

from core import config, cost
from memory.context import build_memory_context
from memory.history import save_conversation
from memory.temporal_parser import is_query_or_question
from voice import tts
from voice.persona import ADDRESS, CHAT_VOICE_MAX_CHARS, DONGCHEN_SYSTEM_PROMPT
from voice.scripts import spoken_summary

DEFAULT_URL = "https://api.minimaxi.com/v1/text/chatcompletion_v2"
DEFAULT_MODEL = "MiniMax-M3"
TIMEOUT = 35.0
MAX_MESSAGE_CHARS = 2000
MAX_HISTORY_CHARS = 600
MAX_TOKENS = 2400
TEMPERATURE = 0.7
DEFAULT_SESSION = "default"

CATEGORY_LABELS = {
    "preference": "偏好",
    "taboo": "忌口",
    "date": "日期",
    "event": "事件",
    "fact": "事实",
}
PROFILE_LABELS = (
    ("dietary_preferences", "饮食偏好"),
    ("taboos", "忌口"),
    ("routines", "作息"),
    ("interests", "兴趣"),
)
OUTPUT_RULE = (
    "【输出格式】只输出一个 JSON 对象，不要代码块，不要多余说明：\n"
    '{"reply_text":"给屏幕看的完整回答，可分段，可用短列表",'
    '"voice_text":"给语音播报的口语结论，120 字以内，不用 Markdown、链接和列表"}\n'
    "voice_text 只说核心结论，口语化、有停顿；完整内容写进 reply_text。"
)
INTENTS = (
    ("reminder", re.compile(r"提醒|闹钟|叫我起床|记得叫我")),
    ("briefing", re.compile(r"简报|今日概况|汇报一下")),
    ("route", re.compile(r"规划.{0,12}(?:路线|行程|路径|游玩|怎么走)|(?:路线|路径|出行|交通)(?:规划|推荐|安排)|怎么(?:走|去|坐车|换乘)|半日游|一日游|自驾路线|地铁换乘")),
    ("food", re.compile(r"吃什么|吃点啥|下午茶|夜宵|早餐|午餐|晚餐|推荐.{0,4}(?:吃|喝)")),
    ("news", re.compile(r"资讯|新闻|行情|比赛")),
    ("health", re.compile(r"喝水|打卡|久坐|运动")),
    ("task", re.compile(r"帮我(?:写|做|改|跑|执行|整理)|执行命令|打开.{0,6}(?:软件|程序)|整理文件")),
)
CODE_RE = re.compile(r"```.*?```", re.DOTALL)
URL_RE = re.compile(r"https?://\S+|www\.\S+")
IMG_RE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
LINK_RE = re.compile(r"\[([^\]]*)\]\([^)]*\)")
LIST_RE = re.compile(r"(?m)^\s*(?:[-*+•]|\d+[.)、])\s*")
MD_RE = re.compile(r"[#*`_~>|\[\]<>\\]")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    session_id: str = DEFAULT_SESSION
    need_voice: bool = True


def api_key() -> str:
    return str(config.env.get("MINIMAX_API_KEY") or "").strip()


def group_id() -> str:
    return str(config.env.get("MINIMAX_GROUP_ID") or "").strip()


def model() -> str:
    return str(config.env.get("MINIMAX_CHAT_MODEL") or DEFAULT_MODEL).strip()


def endpoint() -> str:
    url = str(config.env.get("MINIMAX_CHAT_URL") or DEFAULT_URL).strip()
    gid = group_id()
    if gid and "GroupId=" not in url:
        url += ("&" if "?" in url else "?") + "GroupId=" + gid
    return url


def ready() -> tuple[bool, str]:
    if not api_key():
        return False, "陪聊降级（未配置 MINIMAX_API_KEY）"
    return True, f"MiniMax {model()}"


def detect_intent(message: str) -> str:
    """轻量意图分流钩子：只识别类别，真正的分派留给对应模块。"""
    text = str(message or "")
    if is_query_or_question(text) and re.search(r"日程|安排|待办|干啥|干嘛|有什么事|有啥事", text):
        return "schedule"
    for name, pattern in INTENTS:
        if pattern.search(text):
            return name
    return "chat"


def clean_voice_text(text: str, limit: int = CHAT_VOICE_MAX_CHARS) -> str:
    """语音版硬清洗：去代码块、链接、Markdown 与列表符号，长度恒 ≤ limit。"""
    body = CODE_RE.sub(" ", str(text or ""))
    body = URL_RE.sub(" ", body)
    body = IMG_RE.sub(r"\1", body)
    body = LINK_RE.sub(r"\1", body)
    body = LIST_RE.sub("", body)
    body = MD_RE.sub("", body)
    body = " ".join(body.split())
    if not body:
        body = f"{ADDRESS}，我在。"
    body = spoken_summary(body, limit)
    if ADDRESS not in body:
        body = spoken_summary(f"{ADDRESS}，{body}", limit)
    return body


def ensure_address(text: str) -> str:
    body = str(text or "").strip()
    if not body:
        return f"{ADDRESS}，我在。"
    if ADDRESS in body:
        return body
    return f"{ADDRESS}，{body}"


def memory_block(context: dict[str, Any]) -> str:
    profile = context.get("profile") or {}
    lines: list[str] = []
    nickname = str(profile.get("nickname") or "").strip()
    city = str(profile.get("city") or "").strip()
    if nickname:
        lines.append(f"称呼：{nickname}")
    if city:
        lines.append(f"城市：{city}")
    for key, label in PROFILE_LABELS:
        value = profile.get(key)
        if isinstance(value, list) and value:
            lines.append(f"{label}：" + "、".join(str(item) for item in value))
    memories = context.get("memories") or []
    if memories:
        lines.append("已知记忆：")
        for item in memories:
            label = CATEGORY_LABELS.get(item.get("category"), "事实")
            lines.append(f"- [{label}] {item.get('content')}")
    dormant = context.get("dormant_chain") or []
    if dormant:
        lines.append("[历史演化参考·已失效，仅作因果/对比参考，勿当现状]")
        lines.extend(f"- {item.get('content')}（现状：{item.get('superseded_by_content','')}）" for item in dormant)
    if context.get("core_anchors") or context.get("associations"):
        lines.append("【主动联想与默认推断（必须直接采用，严禁反问已知信息）】")
        lines.append(json.dumps(_json_safe(context.get("core_anchors", {})), ensure_ascii=False))
        lines.extend(str(a.get("reason", "")) for a in context.get("associations", []))
        slots = context.get("inferred_slots", {})
        if slots.get("origin") and slots.get("destination"):
            lines.append(f"默认按从{slots['origin']}出发前往{slots['destination']}给出方案；结尾仅轻带一句如起点不同可告知")
    overview = context.get("schedule_overview") or {}
    if overview.get("items"):
        lines.append("【今天与明天日程摘要】")
        for item in overview["items"]:
            lines.append(f"{item['date']} {item['time']} {item['title']}")
    schedule = context.get("unified_schedule") or {}
    if schedule.get("items"):
        lines.append("【统一日程】" + schedule.get("date_label", ""))
        for item in schedule["items"]:
            lines.append(f"{item['time']} [{item.get('source_label', '记忆')}] {item['title']}")
        if schedule.get("conflicts"):
            lines.append("时间紧张提醒 " + json.dumps(schedule["conflicts"], ensure_ascii=False))
    if not lines:
        return ""
    return "【先生的长期信息（内部参考，自然带出，不要罗列）】\n" + "\n".join(lines)


def _json_safe(value):
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items() if not isinstance(v, (bytes, bytearray, memoryview))}
    if isinstance(value, (tuple, list)):
        return [_json_safe(v) for v in value if not isinstance(v, (bytes, bytearray, memoryview))]
    return value


def build_messages(message: str, context: dict[str, Any]) -> list[dict[str, str]]:
    system = DONGCHEN_SYSTEM_PROMPT
    now = datetime.now()
    days = [now + timedelta(days=n) for n in range(3)]
    weekday = lambda value: "星期" + "一二三四五六日"[value.weekday()]
    system += (
        f"\n【当前时空基准】今天是 {days[0]:%Y-%m-%d}（{weekday(days[0])}，现在 {now:%H:%M}），"
        f"明天是 {days[1]:%Y-%m-%d}（{weekday(days[1])}），"
        f"后天是 {days[2]:%Y-%m-%d}（{weekday(days[2])}）。"
    )
    block = memory_block(context)
    if block:
        system += "\n" + block
    system += "\n" + context.get("web_context", "")
    system += "\n" + OUTPUT_RULE
    messages = [{"role": "system", "content": system}]
    for row in context.get("recent_history") or []:
        role = row.get("role")
        content = " ".join(str(row.get("content") or "").split())[:MAX_HISTORY_CHARS]
        if role == "assistant" and content.startswith("先生，对话大脑这会儿连不上"):
            continue
        if role in {"user", "assistant"} and content:
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": message})
    return messages


def _json(response: httpx.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except ValueError as exc:
        raise RuntimeError(f"对话服务响应异常（HTTP {response.status_code}）") from exc
    if not isinstance(body, dict):
        raise TypeError("对话服务响应异常")
    return body


def parse_output(raw: str) -> tuple[str, str]:
    """解析模型输出；不是 JSON 时整段当作 reply_text。"""
    text = _strip_thinking(str(raw or "").strip())
    data = None
    for candidate in (text, _brace_slice(text)):
        if not candidate:
            continue
        with suppress(ValueError):
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                data = parsed
                break
    if data is None:
        recovered = _recover_output_fields(text)
        if recovered:
            data = recovered
    if data:
        reply = str(data.get("reply_text") or data.get("reply") or "").strip()
        voice = str(data.get("voice_text") or data.get("voice") or "").strip()
        if reply or voice:
            return reply or voice, voice or reply
    return text, text


def _strip_thinking(text: str) -> str:
    return re.sub(r"<think\b[^>]*>.*?(?:</think\s*>|$)", "", text, flags=re.IGNORECASE | re.DOTALL).strip()


def _recover_output_fields(text: str) -> dict[str, str]:
    recovered: dict[str, str] = {}
    for key in ("reply_text", "voice_text"):
        marker = re.search(rf'"{key}"\s*:\s*"', text)
        if not marker:
            continue
        index = marker.end()
        raw_chars: list[str] = []
        closed = False
        while index < len(text):
            char = text[index]
            if char == '"':
                closed = True
                break
            if char == "\\" and index + 1 < len(text):
                raw_chars.extend((char, text[index + 1]))
                index += 2
                continue
            raw_chars.append(char)
            index += 1
        encoded = "".join(raw_chars)
        if not closed and encoded.endswith("\\"):
            encoded = encoded[:-1]
        with suppress(ValueError):
            value = json.loads('"' + encoded + '"')
            if value:
                recovered[key] = value
    return recovered


def _brace_slice(text: str) -> str:
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return ""
    return text[start : end + 1]


async def complete(messages: list[dict[str, str]], client=None) -> tuple[str, dict[str, Any]]:
    payload = {
        "model": model(),
        "stream": False,
        "max_tokens": MAX_TOKENS,
        "temperature": TEMPERATURE,
        "messages": messages,
    }
    use_thinking = model().lower().startswith("minimax")
    trivial = bool(re.fullmatch(r"\s*(?:你好|您好|嗨|在吗|谢谢|晚安)[！!。？?\s]*", messages[-1]["content"]))
    if use_thinking:
        payload["thinking"] = {"type": "disabled" if trivial else "adaptive"}
    headers = {
        "Authorization": f"Bearer {api_key()}",
        "Content-Type": "application/json",
    }
    async def post(body):
        for attempt in range(2):
            try:
                if client is not None:
                    result = await client.post(endpoint(), json=body, headers=headers, timeout=TIMEOUT)
                else:
                    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
                        result = await http.post(endpoint(), json=body, headers=headers)
                if result.status_code not in (502, 503, 504) or attempt:
                    return result
            except (httpx.TimeoutException, httpx.RemoteProtocolError):
                if attempt:
                    raise

    response = await post(payload)
    response_body = {}
    with suppress(ValueError):
        response_body = response.json()
    base = response_body.get("base_resp") if isinstance(response_body, dict) else {}
    status_message = str((base or {}).get("status_msg") or response_body.get("error") or "").lower()
    rejected_thinking = "thinking" in payload and (
        response.status_code == 400 or (base or {}).get("status_code") not in (None, 0)
    ) and any(
        word in status_message for word in ("thinking", "unknown", "invalid", "unsupported")
    )
    if rejected_thinking:
        payload.pop("thinking", None)
        response = await post(payload)
    if response.status_code >= 400:
        raise RuntimeError(f"对话服务 HTTP {response.status_code}")
    body = _json(response)
    base = body.get("base_resp") or {}
    code = base.get("status_code")
    if code not in (None, 0):
        raise RuntimeError(f"对话服务返回 {code}：{base.get('status_msg') or '未知错误'}")
    choices = body.get("choices") or []
    content = ""
    if choices and isinstance(choices[0], dict):
        content = str((choices[0].get("message") or {}).get("content") or "")
    if not content.strip():
        raise RuntimeError("对话服务未返回内容")
    usage = body.get("usage") if isinstance(body.get("usage"), dict) else {}
    return content, usage


def _tool_definitions() -> list[dict[str, Any]]:
    tools = [
        {"type": "function", "function": {"name": "get_schedule", "description": "查询个人本地日程",
         "parameters": {"type": "object", "properties": {"date_hint": {"type": "string"}},
                        "required": ["date_hint"], "additionalProperties": False}}},
        {"type": "function", "function": {"name": "save_schedule_events", "description": "保存明确提出的日程",
         "parameters": {"type": "object", "properties": {"events": {"type": "array", "items": {
             "type": "object", "properties": {"date_hint": {"type": "string"},
                 "time_label": {"type": "string"}, "title": {"type": "string"}},
             "required": ["date_hint", "time_label", "title"], "additionalProperties": False}}},
             "required": ["events"], "additionalProperties": False}}},
        {"type": "function", "function": {"name": "recall_memory", "description": "检索用户的长期记忆",
         "parameters": {"type": "object", "properties": {"query": {"type": "string"}},
                        "required": ["query"], "additionalProperties": False}}},
    ]
    if config.enabled("WEB_SEARCH"):
        tools.append({"type": "function", "function": {"name": "search_web", "description": "搜索实时网页信息",
            "parameters": {"type": "object", "properties": {"queries": {"type": "array", "items": {"type": "string"}}},
                           "required": ["queries"], "additionalProperties": False}}})
    return tools


def _wants_tools(text: str) -> bool:
    return model().lower().startswith(("minimax", "gpt-", "openai")) and bool(
        detect_intent(text) == "schedule"
        or re.search(r"记一下|记住|别忘了|提醒我|帮我安排|计划|综合|总结|对比|怎么选", text)
    )


async def _complete_with_tools(messages, text, context, new_memories, client):
    """Run a short OpenAI-compatible function-call loop with graceful fallback."""
    payload = {
        "model": model(), "stream": False, "max_tokens": MAX_TOKENS,
        "temperature": TEMPERATURE, "messages": list(messages),
        "thinking": {"type": "adaptive"},
        "tools": _tool_definitions(), "tool_choice": "auto",
    }
    headers = {"Authorization": f"Bearer {api_key()}", "Content-Type": "application/json"}

    async def post(body):
        for attempt in range(2):
            try:
                if client is not None:
                    result = await client.post(endpoint(), json=body, headers=headers, timeout=TIMEOUT)
                else:
                    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
                        result = await http.post(endpoint(), json=body, headers=headers)
                if result.status_code not in (502, 503, 504) or attempt:
                    return result
            except httpx.TimeoutException:
                if attempt:
                    raise

    def rejected(response, body):
        base = body.get("base_resp") or {}
        detail = str(base.get("status_msg") or body.get("error") or "").lower()
        return (response.status_code == 400 or base.get("status_code") not in (None, 0)) and any(
            token in detail for token in ("tools", "tool_choice", "thinking", "unknown", "invalid", "unsupported")
        )

    for round_index in range(3):
        body = {}
        response = await post(payload)
        with suppress(ValueError):
            body = response.json()
        if not isinstance(body, dict) or not body:
            body = _json(response)
        if rejected(response, body):
            fallback = dict(payload)
            detail = str((body.get("base_resp") or {}).get("status_msg") or body.get("error") or "").lower()
            if "thinking" in detail:
                fallback.pop("thinking", None)
            if "tools" in detail or "tool_choice" in detail:
                fallback.pop("tools", None)
                fallback.pop("tool_choice", None)
            elif not any(field in detail for field in ("thinking", "tools", "tool_choice")):
                fallback.pop("thinking", None)
                fallback.pop("tools", None)
                fallback.pop("tool_choice", None)
            response = await post(fallback)
            body = _json(response)
            if response.status_code >= 400:
                raise RuntimeError(f"对话服务 HTTP {response.status_code}")
            base = body.get("base_resp") or {}
            if base.get("status_code") not in (None, 0):
                raise RuntimeError(f"对话服务返回 {base.get('status_code')}：{base.get('status_msg') or '未知错误'}")
            payload = fallback
        if response.status_code >= 400:
            raise RuntimeError(f"对话服务 HTTP {response.status_code}")
        base = body.get("base_resp") or {}
        if base.get("status_code") not in (None, 0):
            raise RuntimeError(f"对话服务返回 {base.get('status_code')}：{base.get('status_msg') or '未知错误'}")
        choices = body.get("choices") or []
        if not choices:
            raise RuntimeError("对话服务未返回内容")
        choice = choices[0]
        assistant = choice.get("message") or {}
        calls = assistant.get("tool_calls") or []
        if not calls:
            return str(assistant.get("content") or ""), body.get("usage") or {}
        # Preserve all provider-specific interleaved-thinking fields verbatim.
        saved_message = {
            "role": assistant.get("role", "assistant"),
            "content": assistant.get("content") or "",
            "tool_calls": calls,
        }
        for key in ("reasoning_content", "reasoning_details"):
            if key in assistant:
                saved_message[key] = assistant[key]
        payload["messages"].append(saved_message)
        for call in calls:
            arguments = {}
            function = call.get("function") or {}
            name = function.get("name") or ""
            with suppress(ValueError, TypeError):
                arguments = json.loads(function.get("arguments") or "{}")
            if not isinstance(arguments, dict):
                arguments = {}
            arguments = dict(arguments)
            if name == "get_schedule":
                from memory.schedule_hub import get_unified_schedule
                result = get_unified_schedule(arguments.get("date_hint") or text)
            elif name == "save_schedule_events":
                from memory.neuro_engine import save_structured_events
                from memory.schedule_hub import get_unified_schedule
                result = save_structured_events(arguments.get("events") or [])
                new_memories.extend(result)
                refreshed = get_unified_schedule(text)
                if refreshed.get("items"):
                    context["requested_schedule"] = refreshed
                    context["unified_schedule"] = refreshed
            elif name == "recall_memory":
                from memory.neuro_engine import recall_guided
                result = recall_guided(arguments.get("query") or text, limit=6)
            elif name == "search_web" and config.enabled("WEB_SEARCH"):
                from modules.web_search import search_and_synthesize
                result = await search_and_synthesize(arguments.get("queries") or [text], client=client)
                context["web_context"] = result.get("context_block", "")
            else:
                result = {"error": "unknown or disabled tool"}
            payload["messages"].append({"role": "tool", "tool_call_id": call.get("id", ""),
                                        "name": name, "content": json.dumps(result, ensure_ascii=False, default=str)})
        if round_index == 1:
            payload.pop("tools", None)
            payload.pop("tool_choice", None)
    return "", {}


def _fallback_text(context: dict[str, Any], reason: str) -> str:
    schedule = context.get("requested_schedule") or context.get("unified_schedule") or {}
    if detect_intent(str(context.get("current_message") or "")) == "schedule" and schedule.get("items"):
        rows = [
            f"{item.get('time', '待定')} [{item.get('source_label', '记忆')}] {item.get('title', '')}"
            for item in schedule["items"]
        ]
        return ensure_address(
            f"{schedule.get('date_label', '日程')}，我查到：\n" + "\n".join(rows)
        )
    notes = [str(item.get("content")) for item in (context.get("memories") or [])[:3]]
    body = f"{ADDRESS}，对话大脑这会儿连不上（{reason}），我先用本地记忆陪你。"
    if notes:
        body += "你之前说过：" + "；".join(notes) + "，这些我都记着。"
    body += "等接口恢复，我们接着聊。"
    return body


async def reply(
    message: str,
    session_id: str = DEFAULT_SESSION,
    need_voice: bool = True,
    client=None,
) -> dict[str, Any]:
    """一轮陪聊：记忆注入 → 模型回复 → 双版输出 → 落库记账。"""
    text = str(message or "").strip()[:MAX_MESSAGE_CHARS]
    session = str(session_id or DEFAULT_SESSION).strip() or DEFAULT_SESSION
    context = build_memory_context(text, session)
    context["current_message"] = text
    try:
        from memory.neuro_engine import ingest_message_sync
        new_memories = ingest_message_sync(text)
    except Exception:  # noqa: BLE001 - 记事失败不影响陪聊
        new_memories = []
    if any(m.get("category") in {"event", "date"} for m in new_memories):
        with suppress(Exception):
            from memory.schedule_hub import get_unified_schedule
            refreshed = get_unified_schedule(text)
            if refreshed.get("items"):
                context["requested_schedule"] = refreshed
                context["unified_schedule"] = refreshed
    save_conversation(session, "user", text)

    web_result = {}
    if context.get("needs_web_search") and config.enabled("WEB_SEARCH"):
        from modules.web_search import search_and_synthesize
        web_result = await search_and_synthesize(context.get("search_queries", []), client=client)
        context["web_context"] = web_result.get("context_block", "")
    degraded, reason, usage = False, None, {}
    raw = ""
    if not api_key():
        degraded, reason = True, "未配置 MINIMAX_API_KEY"
    else:
        try:
            if _wants_tools(text):
                raw, usage = await _complete_with_tools(build_messages(text, context), text, context, new_memories, client)
            else:
                raw, usage = await complete(build_messages(text, context), client)
        except httpx.TimeoutException as exc:
            detail = str(exc).strip()[:80]
            degraded = True
            reason = "对话服务响应超时" + (f"（{detail}）" if detail else "")
        except Exception as exc:  # noqa: BLE001 - 对话失败一律优雅降级
            detail = str(exc).strip()[:80] or type(exc).__name__
            degraded, reason = True, f"对话服务暂时不可用（{detail}）"

    if degraded:
        reply_text = _fallback_text(context, reason or "未知原因")
        voice_text = clean_voice_text(reply_text)
    else:
        parsed_reply, parsed_voice = parse_output(raw)
        reply_text = ensure_address(parsed_reply)
        voice_text = clean_voice_text(parsed_voice or parsed_reply)
        tokens = int(usage.get("total_tokens") or 0)
        if tokens > 0:
            with suppress(Exception):  # 记账失败不影响回复
                cost.record("chat", tokens)
    save_conversation(session, "assistant", reply_text, voice_summary=voice_text)
    async def _telemetry():
        try:
            from memory.trainer import record_chat_episode
            await asyncio.to_thread(record_chat_episode, session, text, reply_text, context)
        except (sqlite3.Error, ValueError, TypeError, RuntimeError, KeyError):  # best-effort telemetry
            return
    try:
        import asyncio
        asyncio.create_task(_telemetry())
    except RuntimeError:
        pass
    try:
        import asyncio

        from memory.neuro_engine import enrich_message_async
        asyncio.create_task(enrich_message_async(text, reply_text))
    except RuntimeError:
        pass

    intent = (
        "route"
        if context.get("inferred_slots", {}).get("destination")
        else "schedule"
        if any(m.get("category") in {"event", "date"} for m in new_memories)
        else detect_intent(text)
    )
    result: dict[str, Any] = {
        "reply_text": reply_text,
        "voice_text": voice_text,
        "audio_url": None,
        "new_memories": new_memories,
        "cards": [],
        "pending_confirmation": None,
        "session_id": session,
        "intent": intent,
        "degraded": degraded,
        "reason": reason,
        "model": None if degraded else model(),
        "usage": usage,
    }
    # Business intents are handled locally after the conversational response so the
    # chat contract always carries structured cards without requiring an LLM key.
    try:
        if intent == "route":
            from modules.life_advisor import recommend
            data = await recommend(text, category="route", origin=context.get("inferred_slots", {}).get("origin"), destination=context.get("inferred_slots", {}).get("destination"))
            result["cards"] = data.get("cards", [])
            if degraded and result["cards"]:
                options = "\n".join(
                    f"- {card.get('name', '路线方案')}：{card.get('reason', '')}"
                    for card in result["cards"][:3]
                )
                result["reply_text"] = ensure_address(
                    f"我先按本地离线规划模式给你整理路线：\n{options}"
                )
                result["voice_text"] = clean_voice_text(
                    "本地路线方案。"
                    + "；".join(
                        f"{card.get('name', '路线方案')}，{card.get('reason', '')}"
                        for card in result["cards"][:3]
                    )
                )
        elif intent == "food" and (degraded or re.search(r"今晚|午餐|晚餐|预算|路线|去哪|玩什么", text)):
            from modules.life_advisor import recommend
            data = await recommend(text, category="food")
            result["cards"] = data.get("cards", [])
            if degraded and result["cards"]:
                options = "\n".join(
                    f"- {card.get('name', '本地建议')}：{card.get('reason', '')}"
                    for card in result["cards"][:3]
                )
                notes = [
                    str(item.get("content") or "").strip()
                    for item in (context.get("memories") or [])[:3]
                    if str(item.get("content") or "").strip()
                ]
                memory_note = "我会结合你记过的“" + "；".join(notes) + "”。\n" if notes else ""
                result["reply_text"] = ensure_address(
                    f"我先按本地离线建议给你整理：\n{memory_note}{options}"
                )
                result["voice_text"] = clean_voice_text(
                    "本地建议。"
                    + "；".join(
                        f"{card.get('name', '本地建议')}，{card.get('reason', '')}"
                        for card in result["cards"][:3]
                    )
                )
            else:
                result["reply_text"] += "\n" + "\n".join(f"{c['name']}：{c['reason']}" for c in result["cards"][:3])
        elif intent == "news" and (degraded or re.search(r"今天|最新|看看|行情|比赛", text)):
            from modules.news_advisor import feed
            data = await feed()
            result["cards"] = data.get("items", [])[:3]
        elif intent == "health" and (degraded or re.search(r"刚|今天|打卡|喝了|跑了|运动了", text)):
            import re as _re

            from modules.health import checkin, summary
            if _re.search(r"喝.{0,3}(?:杯|水)", text):
                checkin("water", 1)
            elif _re.search(r"(?:跑|走|运动|锻炼).{0,6}(\d+)\s*分钟", text):
                checkin("exercise", float(_re.search(r"(\d+)\s*分钟", text).group(1)))
            result["cards"] = [summary(days=1)["today"]]
    except (ImportError, KeyError, TypeError, ValueError, RuntimeError):  # structured cards are best effort
        result["cards"] = result.get("cards", [])
    if need_voice:
        try:
            speech = await tts.synthesize(voice_text, "chat")
        except Exception as exc:  # noqa: BLE001 - 语音失败退回字幕
            speech = tts.text_only(voice_text, "chat", f"语音模块异常（{type(exc).__name__}）")
        result["audio_url"] = speech.get("audio_url")
        result["voice"] = {
            key: speech.get(key)
            for key in ("engine", "cached", "chars_used", "degraded", "fallback_text_only", "reason")
        }
    from modules.visual_scene import build_visual_scene
    result["visual_scene"] = build_visual_scene(text, result["reply_text"], intent, context, result["cards"], web_result)
    result["associations"] = context.get("associations", [])
    result["web_sources"] = web_result.get("results", [])
    return result
