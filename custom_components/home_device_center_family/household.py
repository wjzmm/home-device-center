# SPDX-License-Identifier: Apache-2.0
"""Access rules for this integration's own API. HA accounts and ACLs are unchanged."""

from __future__ import annotations

import asyncio
import hashlib
import json
from pathlib import Path
import re
import secrets
import stat
import time
from typing import Any, NamedTuple
import unicodedata

try:
    import probatio as vol
except ImportError:  # HA releases using voluptuous for websocket command schemas.
    import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .household_layout import fields, key, project, require, validate_layout

_KEY = f"{DOMAIN}.household"
_MAX_REVISION = 2**53 - 1
_INVITE_TTL = 15 * 60
_COMMANDS = {
    "read": {},
    "member": {"revision": int, "user_id": str, "role": str, "areas": vol.Any(None, list)},
    "publish": {"revision": int, "layout": vol.Any(None, dict)},
    "control": {"revision": int, "domain": str, "service": str, "data": dict},
    "invite": {"revision": int, "user_id": str, "role": str, "areas": vol.Any(None, list)},
    "cancel_invite": {"user_id": str},
    "inspect": {"ticket": str},
    "join": {"ticket": str},
}
_ERRORS = {
    "offline": "家庭服务未启用",
    "unauthorized": "当前账号无权执行此操作",
    "invalid": "请检查提交的内容",
    "invalid_invite": "邀请已失效，或登录的账号与邀请不符。",
    "conflict": "家庭设置已更新，请刷新后重试",
    "storage": "无法核实家庭设置，请管理员检查存储后重试",
    "failed": "操作未能确认，请刷新查看状态",
}
_DOMAINS = frozenset((
    "light switch climate fan cover vacuum sensor binary_sensor lock water_heater "
    "humidifier sun scene media_player camera event"
).split())
_INDIRECT = {"group", "template", "homeassistant", "demo", "switch_as_x", "light_group"}
_DIMMABLE = {"brightness", "color_temp", "hs", "xy", "rgb", "rgbw", "rgbww", "white"}
# Some bridges expose groups and non-lighting accessories in the light domain.
# These are exclusion hints only. No name or label can grant permission.
_NOT_INDIVIDUAL = re.compile(
    r"总控|总开关|总电源|全屋|全开|全关|全灯|全部|总灯|一键|场景|组合|群组|联动|浴霸|消毒|灭菌|杀菌|"
    r"紫外|臭氧|取暖|加热|保温|热风|暖风|新风|安防|警报|报警|警笛|插座|童锁|倒计时|安全|保护|"
    r"模式开关|门锁|开门|开窗|车库|group|(?:^|[ _.-])(?:all|master|uv)(?:[ _.-]|$)|germicidal|"
    r"steril|ozone|ultraviolet|heat[ _-]?(er|lamp|light|fan)|fresh[ _-]?air|outlet|plug|siren|"
    r"alarm|socket|lock|garage|exhaust", re.I,
)


class _Rejected(Exception):
    """Only known error codes are returned, never a request, state, or exception."""


def _allow(condition) -> None:
    if not condition:
        raise _Rejected("unauthorized")


def _areas(hass):
    return {a.id: a.name for a in ar.async_get(hass).async_list_areas()}


def _rule(role, areas):
    require(role in ("view", "control", "blocked"))
    if areas is not None:
        require(type(areas) is list and len(areas) <= 512 and all(key(a) for a in areas)
                and len(areas) == len(set(areas)))
    return {"role": role, "areas": [] if role == "blocked" else areas}


def _role(user, document):
    if user.is_admin:
        return {"role": "admin", "areas": None}
    return document["members"].get(user.id, {"role": "view", "areas": None})


def _stored(value):
    if value is None:
        return {"revision": 0, "members": {}, "layout": None, "bindings": {}}
    fields(value, "revision members layout bindings")
    require(type(value["revision"]) is int and 0 <= value["revision"] <= _MAX_REVISION)
    require(type(value["members"]) is dict)
    for user_id, rule in value["members"].items():
        require(key(user_id))
        fields(rule, "role areas")
        require(_rule(**rule) == rule)
    validate_layout(value["layout"])
    bindings = value["bindings"]
    require(type(bindings) is dict and all(key(v) for v in bindings.values()))
    require(project(value["layout"], bindings)[1] == bindings)
    return value


def _unique_fields(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs))
    return result


def _snapshot(filename, read_data=True):
    """Read only our Store's file, in the executor, bypassing pending writes.

    HA 2026.12.3 can log WriteError without raising it, return pending data
    from async_load, or quarantine corrupt JSON and return None. None is safe
    as a fresh install only if there is no file and no quarantined copy.
    """
    path = Path(filename)
    try:
        info = path.lstat()
    except FileNotFoundError:
        require(not any(path.parent.glob(path.name + ".corrupt.*")))
        return None, None
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 8 * 1024 * 1024)
    raw = path.read_bytes()
    fingerprint = hashlib.sha256(raw).digest()
    if not read_data:
        return fingerprint, None
    envelope = json.loads(raw, object_pairs_hook=_unique_fields)
    fields(envelope, "version minor_version key data")
    require(envelope["key"] == _KEY and envelope["data"] is not None)
    for name in ("version", "minor_version"):
        require(type(envelope[name]) is int and envelope[name] == 1)
    return fingerprint, _stored(envelope["data"])


def _visible(hass, user, areas, entries):
    """Map allowed entity names to stable registry ids using current HA assignments."""
    selected = None if areas is None else set(areas).intersection(_areas(hass))
    devices = dr.async_get(hass)
    visible = {}
    for e in entries:
        eid = e.entity_id
        if (e.disabled_by or e.hidden_by or e.entity_category or not key(e.id)
                or (not user.is_admin and eid.startswith("scene."))
                or eid.partition(".")[0] not in _DOMAINS
                or not user.permissions.check_entity(eid, POLICY_READ)):
            continue
        device = devices.async_get(e.device_id) if e.device_id else None
        if e.device_id and (not device or device.disabled_by):
            continue
        # An entity's area overrides its parent device, never infer from a drawing.
        area = e.area_id if e.area_id is not None else getattr(device, "area_id", None)
        if selected is not None and area not in selected:
            continue
        visible[eid] = e.id
    return visible


def _read(hass, doc, user, users, invitations):
    rule = _role(user, doc)
    result = {"revision": doc["revision"], **rule, "allowed": [], "layout": None}
    if rule["role"] == "blocked":
        return result
    if user.is_admin:
        result.update(
            users=[{"id": u.id, "name": u.name or "", "is_admin": u.is_admin,
                    "is_active": u.is_active,
                    "invite_expires": invitations[u.id].expires if u.id in invitations else None,
                    **_role(u, doc)}
                   for u in users if not u.system_generated],
            area_options=[{"id": k, "name": v} for k, v in _areas(hass).items()],
            allowed=None,
        )
    entries = er.async_get(hass).entities.values()
    visible = _visible(hass, user, rule["areas"], entries)
    if not user.is_admin:
        result["allowed"] = sorted(visible)
    if rule["areas"] is None:
        result["layout"], _ = project(doc["layout"], visible, doc["bindings"])
    return result


def _target_rule(hass, users, msg):
    target = next((u for u in users if u.id == msg["user_id"]), None)
    _allow(target and not target.system_generated and not target.is_admin)
    require(key(target.id))
    rule = _rule(msg["role"], msg["areas"])
    if msg["areas"] is not None:
        require(set(msg["areas"]).issubset(_areas(hass)))
    return target, rule


def _with_rule(doc, user_id, rule):
    members = dict(doc["members"])
    if rule == {"role": "view", "areas": None}:
        members.pop(user_id, None)
    else:
        members[user_id] = rule
    return {**doc, "members": members}


def _change(hass, doc, user, users, action, msg):
    _allow(user.is_admin)
    if action == "publish":
        layout = msg["layout"]
        validate_layout(layout)
        entries = er.async_get(hass).entities.values()
        layout, bindings = project(layout, _visible(hass, user, None, entries))
        return {**doc, "layout": layout, "bindings": bindings}
    target, rule = _target_rule(hass, users, msg)
    return _with_rule(doc, target.id, rule)


class _Invite(NamedTuple):
    """One in-memory offer per recipient. No portable login or persisted secret."""
    digest: bytes
    issuer: str
    role: str
    areas: tuple[str, ...] | None
    expires: int
    deadline: float


def _prune(invitations, users, hass):
    """Called with a fresh HA user list while holding the household lock."""
    accounts = {u.id: u for u in users if u.is_active and not u.system_generated}
    now, tick = time.time(), time.monotonic()
    areas = _areas(hass)
    for uid, offer in list(invitations.items()):
        if (now >= offer.expires or tick >= offer.deadline
                or uid not in accounts or accounts[uid].is_admin
                or offer.issuer not in accounts or not accounts[offer.issuer].is_admin
                or (offer.areas and not set(offer.areas).issubset(areas))):
            del invitations[uid]


def _issue(invitations, hass, user, users, msg):
    _allow(user.is_admin)
    target, rule = _target_rule(hass, users, msg)
    _allow(target.is_active)
    require(rule["role"] in ("view", "control") and rule["areas"] != [])
    areas = tuple(rule["areas"]) if rule["areas"] else None
    ticket = secrets.token_urlsafe(32)
    expires = int(time.time()) + _INVITE_TTL
    invitations[target.id] = _Invite(
        hashlib.sha256(ticket.encode("ascii")).digest(), user.id, rule["role"],
        areas, expires, time.monotonic() + _INVITE_TTL,
    )
    return {"ticket": ticket, "expires": expires}


def _offer_rule(invitations, user, ticket):
    offer = invitations.get(user.id)
    if (not offer or not isinstance(ticket, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", ticket)
            or not secrets.compare_digest(offer.digest, hashlib.sha256(ticket.encode("ascii")).digest())):
        raise _Rejected("invalid_invite")
    return _rule(offer.role, list(offer.areas) if offer.areas else None)


async def _control(hass, connection, doc, user, msg):
    rule = _role(user, doc)
    _allow(rule["role"] == "control")
    domain, service, data = msg["domain"], msg["service"], msg["data"]
    _allow(domain in ("light", "fan") and service in ("turn_on", "turn_off"))
    require(type(data) is dict)
    eid = data.get("entity_id")
    require(isinstance(eid, str) and re.fullmatch(domain + r"\.\w{1,245}", eid))
    bright = "brightness" in data
    fields(data, "entity_id brightness" if bright else "entity_id")
    if bright:
        require(domain == "light" and service == "turn_on"
                and type(data["brightness"]) is int and 1 <= data["brightness"] <= 255)

    entity = er.async_get(hass).async_get(eid)
    _allow(entity and entity.entity_id == eid and entity.device_id
           and entity.platform and entity.platform not in _INDIRECT
           and eid in _visible(hass, user, rule["areas"], [entity])
           and user.permissions.check_entity(eid, POLICY_CONTROL))
    device = dr.async_get(hass).async_get(entity.device_id)
    _allow(device and device.entry_type != "service")
    state = hass.states.get(eid)
    _allow(state and state.entity_id == eid and state.state in ("on", "off"))
    attrs = state.attributes
    _allow(not attrs.get("restored") and not attrs.get("assumed_state")
           and not any(k in attrs for k in ("entity_id", "members", "group_members"))
           and not attrs.get("is_group"))
    labels = [eid, entity.platform, attrs.get("friendly_name"), getattr(entity, "original_name", None),
              getattr(entity, "name", None), getattr(device, "model", None),
              getattr(device, "name", None), getattr(device, "name_by_user", None)]
    _allow(not any(_NOT_INDIVIDUAL.search(unicodedata.normalize("NFKC", text))
                   for text in labels if isinstance(text, str)))
    if bright:
        modes = attrs.get("supported_color_modes")
        _allow(isinstance(modes, (list, tuple, set, frozenset)) and modes
               and all(m in _DIMMABLE for m in modes))
    context = connection.context(msg)
    _allow(context.user_id == user.id and hass.services.has_service(domain, service))
    # No caller-supplied target, context, device list, or arbitrary service data.
    payload = {"entity_id": eid}
    if bright:
        payload["brightness"] = data["brightness"]
    try:
        await hass.services.async_call(domain, service, payload, blocking=True, context=context)
    except Exception as exc:
        raise _Rejected("failed") from exc


class _Household:
    def __init__(self, hass):
        self.lock = asyncio.Lock()
        self.store = Store(hass, 1, _KEY, private=True, atomic_writes=True)
        self.doc = None
        self.fingerprint = None
        self.generation = None
        self.invitations: dict[str, _Invite] = {}

    async def request(self, hass, connection, action, msg):
        require(msg["type"] == f"hdc_family/{action}"
                and msg.keys() == {"type", "id", *_COMMANDS[action]})
        generation = self.generation
        async with self.lock:
            doc = self.doc
            if doc is None or not generation or generation is not self.generation:
                raise _Rejected("offline")
            session = connection.user
            _allow(session and session.is_active and not session.system_generated)
            # Never serve a cached grant or overwrite a changed or damaged file.
            try:
                stamp, _ = await hass.async_add_executor_job(_snapshot, self.store.path, False)
                require(stamp == self.fingerprint)
            except Exception as exc:
                raise _Rejected("storage") from exc
            users = []
            if (action in ("inspect", "join")
                    or (session.is_admin and action in ("read", "member", "invite", "cancel_invite"))):
                users = await hass.auth.async_get_users()
                user = next((u for u in users if u.id == session.id), None)
            else:
                user = await hass.auth.async_get_user(session.id)
            _allow(user and user.id == session.id and user.is_active and not user.system_generated
                   and session.is_admin == user.is_admin and connection.user is session)
            if generation is not self.generation or hass.is_stopping:
                raise _Rejected("offline")
            if users and self.invitations:
                _prune(self.invitations, users, hass)
            if action == "read":
                return _read(hass, doc, user, users, self.invitations)
            if action == "cancel_invite":
                _allow(user.is_admin)
                require(key(msg["user_id"]))
                if self.invitations.pop(msg["user_id"], None) is None:
                    raise _Rejected("invalid_invite")
                return {"cancelled": True}
            if action in ("inspect", "join"):
                # Only the authenticated recipient may preview or apply this exact
                # rule. The client cannot substitute its own role, areas or target.
                rule = _offer_rule(self.invitations, user, msg["ticket"])
                if action == "inspect":
                    areas = _areas(hass)
                    return {**rule, "rooms": [areas[a] for a in rule["areas"] or ()]}
                require(doc["revision"] < _MAX_REVISION)
                del self.invitations[user.id]
                updated = _with_rule(doc, user.id, rule)
            else:
                _allow(user.is_admin if action != "control" else _role(user, doc)["role"] == "control")
                require(type(msg["revision"]) is int)
                if msg["revision"] != doc["revision"]:
                    raise _Rejected("conflict")
                if action == "control":
                    await _control(hass, connection, doc, user, msg)
                    return {"revision": doc["revision"]}
                require(doc["revision"] < _MAX_REVISION)
                if action == "invite":
                    return _issue(self.invitations, hass, user, users, msg)
                updated = _change(hass, doc, user, users, action, msg)

            await self.save(hass, updated)
            # Other accounts can still accept their own offers against the
            # latest document. Only a drawing change affects the entire family.
            if action == "publish":
                self.invitations.clear()
            elif action == "member":
                self.invitations.pop(msg["user_id"], None)
            return {"revision": updated["revision"]}


    async def save(self, hass, updated):
        """Called only by a current holder of the household lock."""
        updated["revision"] += 1
        try:
            await self.store.async_save(updated)
            stamp, persisted = await hass.async_add_executor_job(_snapshot, self.store.path)
            require(persisted == updated)
        except Exception as exc:
            raise _Rejected("storage") from exc
        self.doc, self.fingerprint = persisted, stamp

def _command(action):
    schema = {vol.Required("type"): f"hdc_family/{action}"}
    schema.update({vol.Required(k): v for k, v in _COMMANDS[action].items()})

    @websocket_api.websocket_command(schema)
    @websocket_api.async_response
    async def handle(hass, connection, msg: dict[str, Any]):
        try:
            result = await hass.data[_KEY].request(hass, connection, action, msg)
        except _Rejected as exc:
            code = exc.args[0]
        except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
            code = "invalid"
        except Exception:
            code = "failed"
        else:
            connection.send_result(msg["id"], result)
            return
        connection.send_error(msg["id"], code, _ERRORS[code])

    return handle


async def async_setup(hass) -> None:
    """Register commands once. A reloaded entry rereads only durable policy."""
    runtime = hass.data.get(_KEY)
    if runtime is None:
        runtime = _Household(hass)
        for action in _COMMANDS:
            websocket_api.async_register_command(hass, _command(action))
        hass.data[_KEY] = runtime
    async with runtime.lock:
        if runtime.generation is None:
            try:
                stamp, persisted = await hass.async_add_executor_job(_snapshot, runtime.store.path)
                require(stamp is not None or runtime.fingerprint is None)
                require(await runtime.store.async_load() == persisted)
                runtime.doc, runtime.fingerprint = _stored(persisted), stamp
            except Exception:
                raise ValueError("Unable to load household settings") from None
            runtime.generation = object()


async def async_unload(hass) -> None:
    """HA retains registered commands, so invalidate queued calls and disable them."""
    runtime = hass.data.get(_KEY)
    if runtime is not None:
        runtime.generation = None
        async with runtime.lock:
            runtime.doc = None
            runtime.invitations.clear()
