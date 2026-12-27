# SPDX-License-Identifier: Apache-2.0
"""One-use application links. No public login, status lookup or account creation."""
from __future__ import annotations

import asyncio
from collections import deque
import hashlib
import json
import re
import secrets
import time
import unicodedata

from homeassistant.auth import const as auth_const
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView

from . import household as hh

vol = hh.vol
_KEY = hh.DOMAIN + ".enrollment"
_TTL = 900
_MAX_REQUESTS = 12
_ACTIONS = {
    "list": {}, "start": {}, "cancel": {},
    "deny": {"request_id": str},
    "approve": {"request_id": str, "revision": int, "role": str, "areas": vol.Any(None, list)},
}
_MESSAGES = {
    "unauthorized": "仅限管理员",
    "expired": "申请已过期或已处理",
    "unavailable": "本地账号服务不可用",
    "conflict": "本次操作未提交，请刷新后重试",
    "duplicate": "请使用其他登录名",
    "invalid": "请核对房间和权限",
    "failed": "未能完成操作",
    "storage": "未能保存，请重新申请",
    "partial": "请在 HA 核对账号状态后再继续",
}


def _check(ok, code="invalid"):
    if not ok:
        raise hh._Rejected(code)


def _provider(hass):
    return hass.auth.get_auth_provider("homeassistant", None)


def _admin(user):
    return bool(user and user.is_active and user.is_admin and not user.system_generated)


def _digest(ticket):
    return hashlib.sha256(ticket.encode("ascii")).digest()


def _fresh(item):
    return (item is not None and item["expires"] > time.time()
            and item["deadline"] > time.monotonic())


def _window():
    return {"expires": int(time.time()) + _TTL, "deadline": time.monotonic() + _TTL}


def _fields(data):
    _check(isinstance(data, dict) and data.keys() == {"ticket", "name", "username"})
    ticket, name, login = data["ticket"], data["name"], data["username"]
    _check(isinstance(ticket, str) and re.fullmatch(r"[A-Za-z0-9_-]{43}", ticket), "expired")
    _check(isinstance(name, str) and 1 <= len(name.strip()) <= 32)
    _check(not any(unicodedata.category(c)[0] == "C" or c in "<>\u2028\u2029" for c in name))
    _check(isinstance(login, str) and re.fullmatch(r"[a-z][a-z0-9_]{2,31}", login))
    return ticket, name.strip(), login


class _Applications:
    def __init__(self):
        self.enabled = False
        self.offer = None
        self.pending = {}
        self.attempts = deque(maxlen=40)

    def prune(self, users):
        if not _fresh(self.offer) or self.offer["issuer"] not in users:
            self.offer = None
        for key, item in list(self.pending.items()):
            if not _fresh(item) or item["issuer"] not in users:
                self.pending.pop(key)

    def submit(self, data):
        # No await between verification, consumption and queue insertion.
        ticket, name, login = _fields(data)
        item = self.offer
        _check(self.enabled and _fresh(item)
               and secrets.compare_digest(item["digest"], _digest(ticket)), "expired")
        _check(len(self.pending) < _MAX_REQUESTS, "busy")
        identifier = secrets.token_urlsafe(18)
        code = f"{secrets.randbelow(1000000):06d}"
        while any(p["code"] == code for p in self.pending.values()):
            code = f"{secrets.randbelow(1000000):06d}"
        req = {**_window(), "name": name, "username": login, "code": code,
               "id": identifier, "issuer": item["issuer"]}
        self.offer = None
        self.pending[identifier] = req
        return {"code": code, "expires": req["expires"]}

    async def manage(self, hass, connection, action, msg):
        _check(msg.keys() == {"id", "type", *_ACTIONS[action]})
        runtime = hass.data[hh._KEY]
        current = runtime.generation
        session = connection.user
        _check(_admin(session), "unauthorized")
        async with runtime.lock:
            users = {u.id: u for u in await hass.auth.async_get_users() if _admin(u)}
            _check(session.id in users and connection.user is session, "unauthorized")
            _check(self.enabled and current and runtime.generation is current
                   and not hass.is_stopping, "unavailable")
            self.prune(users)
            doc = runtime.doc
            if action == "list":
                return {"revision": doc["revision"],
                        "available": _provider(hass) is not None,
                        "link_expires": self.offer["expires"] if self.offer else None,
                        "area_options": [{"id": k, "name": v} for k, v in hh._areas(hass).items()],
                        "pending": [{k: p[k] for k in ("id", "name", "username", "code", "expires")}
                                    for p in self.pending.values()]}
            if action == "cancel":
                self.offer = None
                return {"cancelled": True}
            if action == "start":
                _check(_provider(hass) and len(self.pending) < _MAX_REQUESTS, "unavailable")
                ticket = secrets.token_urlsafe(32)
                self.offer = {**_window(), "issuer": session.id, "digest": _digest(ticket)}
                return {"ticket": ticket, "expires": self.offer["expires"]}
            request_id = msg["request_id"]
            _check(request_id in self.pending, "expired")
            if action == "deny":
                self.pending.pop(request_id)
                return {"done": True}
            _check(action == "approve" and type(msg["revision"]) is int
                   and msg["revision"] == doc["revision"] < hh._MAX_REVISION, "conflict")
            _check(msg["role"] in ("view", "control"))
            rule = hh._rule(msg["role"], msg["areas"])
            _check(rule["areas"] is None or
                   (rule["areas"] and set(rule["areas"]) <= hh._areas(hass).keys()))
            stamp, _ = await hass.async_add_executor_job(hh._snapshot, runtime.store.path, False)
            _check(stamp == runtime.fingerprint, "conflict")
            req = self.pending[request_id]
            _check(_fresh(req), "expired")
            _check(_admin(await hass.auth.async_get_user(session.id)) and connection.user is session,
                   "unauthorized")
            _check(self.enabled and current is runtime.generation and not hass.is_stopping,
                   "unavailable")
            self.pending.pop(request_id)
            return await _provision(hass, runtime, req, rule, session.id)


async def _provision(hass, runtime, req, rule, admin_id):
    """Use HA's local provider. Never modify or reuse a pre-existing identity."""
    auth = hass.auth
    provider = _provider(hass)
    _check(provider is not None, "unavailable")
    gid = auth_const.GROUP_ID_READ_ONLY if rule["role"] == "view" else auth_const.GROUP_ID_USER
    group = await auth.async_get_group(gid)
    _check(group and group.id == gid and not group.policy.get("admin"), "unavailable")
    login = req["username"]
    _check(not any(str(c.data.get("username", "")).strip().casefold() == login
                   for c in await provider.async_credentials()), "duplicate")
    secret = secrets.token_urlsafe(21)
    try:
        await provider.async_add_auth(login, secret)
    except Exception as exc:
        if type(exc).__name__ == "InvalidUsername":
            raise hh._Rejected("duplicate") from None
        raise hh._Rejected("partial") from None
    user = credential = None
    try:
        credential = await provider.async_get_or_create_credentials({"username": login})
        _check(credential.is_new and credential.data.get("username") == login, "partial")
        _check(_admin(await auth.async_get_user(admin_id)) and not hass.is_stopping, "unauthorized")
        user = await auth.async_create_user(req["name"], group_ids=[gid], local_only=True)
        _check(not user.is_admin and not user.is_owner and user.local_only
               and [g.id for g in user.groups] == [gid], "partial")
        await auth.async_link_user(user, credential)
        _check(await auth.async_get_user_by_credentials(credential) == user, "partial")
        _check(_admin(await auth.async_get_user(admin_id)) and not hass.is_stopping, "unauthorized")
        _check(rule["areas"] is None or set(rule["areas"]) <= hh._areas(hass).keys(), "conflict")
        await runtime.save(hass, hh._with_rule(runtime.doc, user.id, rule))
    except (Exception, asyncio.CancelledError):
        # Only clean up objects from this transaction. Don't remove an unrelated
        # credential if another administrator modified the account in the meantime.
        try:
            linked = bool(user and credential in user.credentials)
            if user is not None:
                _check(not user.is_owner and not user.is_admin and
                       all(c is credential for c in user.credentials), "partial")
                await auth.async_remove_user(user)
            if not linked:
                refs = await provider.async_credentials()
                _check(not any(c.data.get("username") == login for c in refs), "partial")
                await provider.async_remove_auth(login)
        except Exception:
            raise hh._Rejected("partial") from None
        raise
    return {"username": login, "password": secret}


class _ApplyView(HomeAssistantView):
    url = "/api/hdc_family/apply"
    name = "api:hdc_family:apply"
    requires_auth = False

    def __init__(self, queue):
        self.queue = queue

    async def post(self, request):
        def response(body, status=200):
            return self.json(body, status, headers={"Cache-Control": "no-store"})
        q = self.queue
        if not q.enabled or not _fresh(q.offer):
            return response({"error": "expired"}, 410)
        if (request.content_type != "application/json" or request.query_string
                or request.content_length is None or not 0 < request.content_length <= 1024
                or request.headers.get("Content-Encoding", "identity") != "identity"
                or request.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"
                or request.headers.get("Origin") != str(request.url.origin())):
            return response({"error": "invalid"}, 400)
        now = time.monotonic()
        if len(q.attempts) == q.attempts.maxlen and q.attempts[0] > now - 60:
            return response({"error": "busy"}, 429)
        q.attempts.append(now)
        try:
            body = await asyncio.wait_for(request.read(), timeout=5)
            _check(len(body) <= 1024)
            result = q.submit(json.loads(body.decode("utf-8")))
        except hh._Rejected as exc:
            code = exc.args[0]
            return response({"error": code}, {"expired": 410, "busy": 429}.get(code, 400))
        except (ValueError, TimeoutError, asyncio.TimeoutError, RecursionError):
            return response({"error": "invalid"}, 400)
        return response(result)


def _command(action):
    @websocket_api.websocket_command({vol.Required("type"): f"hdc_family/enroll_{action}",
                                      **{vol.Required(k): v for k, v in _ACTIONS[action].items()}})
    @websocket_api.async_response
    async def command(hass, connection, msg):
        try:
            result = await hass.data[_KEY].manage(hass, connection, action, msg)
        except hh._Rejected as exc:
            code = exc.args[0]
        except (ValueError, TypeError, KeyError):
            code = "invalid"
        except Exception:
            code = "failed"
        else:
            connection.send_result(msg["id"], result)
            return
        connection.send_error(msg["id"], code, _MESSAGES.get(code, "请核对后重试"))
    return command


async def async_setup(hass):
    q = hass.data.get(_KEY)
    if q is None:
        q = _Applications()
        hass.http.register_view(_ApplyView(q))
        for action in _ACTIONS:
            websocket_api.async_register_command(hass, _command(action))
        hass.data[_KEY] = q
    q.enabled = True


async def async_unload(hass):
    if q := hass.data.get(_KEY):
        q.enabled = False
        q.offer = None
        q.pending.clear()
        q.attempts.clear()
