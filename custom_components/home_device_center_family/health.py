# SPDX-License-Identifier: Apache-2.0
"""On-demand, admin-only health summaries. No polling or device commands."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime
import os
import re
import time

try:
    import probatio as vol
except ImportError:
    import voluptuous as vol

from homeassistant import const
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.helpers import device_registry as dr, entity_registry as er

from .const import DOMAIN

_KEY = f"{DOMAIN}.health"
_COMMAND = "hdc_family/health"
# Never include a custom config entry title, account or hardware identifier.
_KNOWN = frozenset((
    "xiaomi_home", "uiot_home", "uiot_floor", "midea", "homekit", "homekit_controller",
    "mqtt", "matter", "esphome", "zha", "hue", "thread", "bluetooth", "backup", "hassio",
    "mobile_app", "cast", "dlna_dmr", "dreame_vacuum",
))
_LIMIT = 250
_ERROR = {"setup_error", "setup_retry", "migration_error", "failed_unload"}
_BACKUP_KEYS = {
    "automatic_backup": "event", "automatic_backup_event": "event",
    "backup_manager_state": "manager", "manager_state": "manager",
    "last_successful_automatic_backup": "success",
    "next_scheduled_automatic_backup": "next",
}


def _storage(path):
    """Use blocks available to an unprivileged writer, excluding reserved space."""
    try:
        fs = os.statvfs(path)
        total, free = fs.f_blocks * fs.f_frsize, fs.f_bavail * fs.f_frsize
        if 0 <= free <= total and total > 0:
            return {"total": total, "free": free}
    except (OSError, ValueError):
        pass
    return None


def _epoch(value):
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is not None and dt.year >= 1970:
            return int(dt.timestamp())
    except (AttributeError, TypeError, ValueError, OverflowError, OSError):
        pass
    return None


def _backup(entries, states, now):
    # HA reports automatic runs. Manual backups and file integrity are out of scope.
    data = dict(manager=None, success=None, event=None, event_at=None, next=None)
    for item in entries:
        if item.platform != "backup":
            continue
        eid = item.entity_id
        slug = eid.partition(".")[2]
        field = _BACKUP_KEYS.get(getattr(item, "translation_key", None))
        if field is None and slug.startswith("backup_"):
            field = _BACKUP_KEYS.get(slug[len("backup_"):])
        if field is None:
            continue
        s = states.get(eid)
        if not s or s.attributes.get("restored") or s.state in ("unavailable", "unknown"):
            continue
        if field == "event" and eid.startswith("event."):
            kind = s.attributes.get("event_type")
            stamp = _epoch(s.state)
            if (stamp and stamp <= now and stamp >= (data["event_at"] or 0)
                    and kind in ("completed", "failed", "in_progress")):
                data.update(event=kind, event_at=stamp)
        elif eid.startswith("sensor."):
            if field == "manager":
                if s.state in ("idle", "blocked", "create_backup", "receive_backup",
                               "restore_backup", "creating", "restoring", "receiving", "creating_backup",
                               "restoring_backup", "receiving_backup"):
                    data["manager"] = s.state
            elif field in ("success", "next"):
                stamp = _epoch(s.state)
                if stamp and (stamp <= now if field == "success" else stamp >= now):
                    data[field] = stamp
    return data


def _integrations(entries):
    result = dict(total=0, loaded=0, failed=0, pending=0, disabled=0)
    problems = Counter()
    for entry in entries:
        if getattr(entry, "source", None) == "ignore":
            continue
        result["total"] += 1
        state = getattr(entry.state, "value", entry.state)
        if entry.disabled_by:
            result["disabled"] += 1
        elif state == "loaded":
            result["loaded"] += 1
        elif state in _ERROR:
            result["failed"] += 1
            problems[entry.domain if entry.domain in _KNOWN else "other"] += 1
        else:
            result["pending"] += 1
    result["issues"] = [{"source": name, "count": n} for name, n in sorted(problems.items())]
    return result


def _display_name(device):
    """Keep short device labels. Do not copy network addresses, credentials or serial numbers."""
    text = getattr(device, "name_by_user", None) or getattr(device, "name", None)
    if not isinstance(text, str) or not 0 < len(text) <= 48:
        return None
    text = text.strip()
    if (not re.fullmatch(r"[\w ·、（）()\-]+", text)
            or re.search(r"\d{5}|[a-f0-9]{10}|[a-z0-9_-]{20}|(?:[a-f0-9]{2}[- ]){5}"
                         r"|token|password|secret|密码|密钥|验证码|序列号|账号|户号", text, re.I)
            or sum(c.isdigit() for c in text) >= 7):
        return None
    return text


def _diagnostic(device, entries, values, kind, signals, failed):
    """Explain only observable conditions. State values and entity identifiers stay local."""
    if not entries:
        # No visible, readable entity. Do not identify this device, even to a stale admin.
        return {"kind": "empty", "source": "other", "total": 0, "down": 0}
    reason = None
    main = [e for e in entries if not e.entity_category]
    affected = [e for e, value in zip(main, values)
                if value == "unavailable" or (kind == "unknown" and value in (None, "", "unknown"))]
    sources = {e.platform for e in (affected or entries)}
    source = next(iter(sources)) if len(sources) == 1 else None
    if not values:
        kind = "empty"
    elif affected and all(getattr(e, "config_entry_id", None) in failed for e in affected):
        reason = "entry"
    elif signals.get(getattr(device, "via_device_id", None)) == {"off"}:
        reason = "gateway"
    elif kind == "unknown" and None in values:
        reason = "missing"
    row = {"kind": kind, "source": source if source in _KNOWN else "other",
           "total": len(values), "down": values.count("unavailable"),
           "name": _display_name(device), "reason": reason}
    # Only the opaque registry key required by the HA details link.
    if isinstance(device.id, str) and re.fullmatch(r"[a-f0-9]{32}", device.id):
        row["device_id"] = device.id
    return row


def _equipment(devices, entities, states, *, diagnostics=None, failed=frozenset()):
    """A missing state does not prove an outage. A bridge may expose no heartbeat."""
    counts = dict(total=len(devices), ready=0, partial=0, unavailable=0, unknown=0, disabled=0)
    active = {d.id: d for d in devices if not d.disabled_by}
    counts["disabled"] = len(devices) - len(active)
    parents = {d.via_device_id for d in devices if d.id in active and getattr(d, "via_device_id", None) in active}
    signals = defaultdict(set)
    main = defaultdict(list)
    visible = defaultdict(list)
    for item in entities:
        if item.device_id not in active:
            continue
        visible[item.device_id].append(item)
        s = states.get(item.entity_id)
        current = s if s and not s.attributes.get("restored") else None
        if (item.device_id in parents and item.entity_id.startswith("binary_sensor.")
                and current and current.attributes.get("device_class") == "connectivity"
                and current.state in ("on", "off")):
            signals[item.device_id].add(current.state)
        if not item.entity_category:
            main[item.device_id].append(current.state if current else None)

    # Limit work as well as response size. Always prioritize unavailable devices.
    buckets = {"unavailable": [], "partial": [], "unknown": [], "empty": []}
    for uid in active:
        values = main[uid]
        down = values.count("unavailable")
        if not values:
            kind = "unknown"
        elif down == len(values):
            kind = "unavailable"
        elif down:
            kind = "partial"
        elif any(v is None or v in ("", "unknown") for v in values):
            kind = "unknown"
        else:
            kind = "ready"
        counts[kind] += 1
        if diagnostics is not None and kind != "ready":
            queue = buckets[kind if values else "empty"]
            if len(queue) < _LIMIT:
                queue.append(uid)
    if diagnostics is not None:
        for kind, queue in buckets.items():
            for uid in queue[:_LIMIT - len(diagnostics)]:
                diagnostics.append(_diagnostic(
                    active[uid], visible[uid], main[uid], kind, signals, failed))
    bridges = dict(total=len(parents), connected=0, disconnected=0, unknown=0)
    for uid in parents:
        seen = signals[uid]
        bridges["connected" if seen == {"on"} else "disconnected" if seen == {"off"} else "unknown"] += 1
    return counts, bridges


def _snapshot(hass, user, storage):
    now = int(time.time())
    version = getattr(const, "__version__", "")
    raw = getattr(hass.state, "value", hass.state)
    state = str(raw if isinstance(raw, str) else getattr(hass.state, "name", "")).lower()
    report = {
        "checked_at": now,
        "core": {
            "version": version if isinstance(version, str) and re.fullmatch(
                r"[0-9]{1,4}\.\d{1,2}\.\d{1,3}(?:[.a-z0-9-]{1,20})?", version) else None,
            "state": state if state in ("running", "starting", "not_running", "stopping") else None,
        },
        "storage": storage, "backup": None, "devices": None, "gateways": None, "integrations": None,
    }
    # A missing optional source must not turn the entire report green or hide other results.
    failed = set()
    try:
        entries = list(hass.config_entries.async_entries())
        report["integrations"] = _integrations(entries)
        failed = {entry.entry_id for entry in entries if getattr(entry, "entry_id", None)
                  and not entry.disabled_by and getattr(entry, "source", None) != "ignore"
                  and getattr(entry.state, "value", entry.state) in _ERROR}
    except (AttributeError, KeyError, RuntimeError, TypeError, ValueError):
        pass
    try:
        entities = [e for e in er.async_get(hass).entities.values()
                    if not e.disabled_by and not e.hidden_by
                    and user.permissions.check_entity(e.entity_id, POLICY_READ)]
        report["backup"] = _backup(entities, hass.states, now)
        devices = dr.async_get(hass).devices.values()
        diagnostics = []
        report["devices"], report["gateways"] = _equipment(
            devices, entities, hass.states, diagnostics=diagnostics, failed=failed)
        report["diagnostics"] = diagnostics
    except (AttributeError, KeyError, RuntimeError, TypeError, ValueError):
        pass
    return report


def _admin(user):
    return user and user.is_active and user.is_admin and not user.system_generated


@websocket_api.websocket_command({vol.Required("type"): _COMMAND})
@websocket_api.async_response
async def _health(hass, connection, msg):
    ident = msg["id"]
    if msg.keys() != {"id", "type"} or msg["type"] != _COMMAND:
        connection.send_error(ident, "invalid", "检查请求无效")
        return
    generation = hass.data.get(_KEY)
    if generation is None or hass.is_stopping:
        connection.send_error(ident, "offline", "家庭服务未启用")
        return
    try:
        session = connection.user
        if not _admin(session):
            connection.send_error(ident, "unauthorized", "仅限管理员")
            return
        storage = await hass.async_add_executor_job(_storage, hass.config.config_dir)
        user = await hass.auth.async_get_user(session.id)
        if (connection.user is not session or not _admin(session) or not _admin(user)
                or user.id != session.id):
            connection.send_error(ident, "unauthorized", "仅限管理员")
            return
        if hass.data.get(_KEY) is not generation or hass.is_stopping:
            connection.send_error(ident, "offline", "家庭服务未启用")
            return
        report = _snapshot(hass, user, storage)
    except Exception:
        connection.send_error(ident, "failed", "暂时无法读取系统状态")
        return
    connection.send_result(ident, report)


async def async_setup(hass):
    if _KEY not in hass.data:
        websocket_api.async_register_command(hass, _health)
    if hass.data.get(_KEY) is None:
        hass.data[_KEY] = object()


async def async_unload(hass):
    if _KEY in hass.data:
        hass.data[_KEY] = None
