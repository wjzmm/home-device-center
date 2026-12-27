# SPDX-License-Identifier: Apache-2.0
"""Validate the public drawing format. Never store the original upload or HA state."""

from __future__ import annotations

import json
import math
import re

_PIECES = frozenset((
    "bed rug sofa chair armchair table coffee_table side_table nightstand shelf wardrobe "
    "kitchen sink washer fridge shower toilet plant bench tv"
).split())
_LAMPS = {"lamp", "spot", "strip"}
_MARKERS = _LAMPS | {"floor", "air", "heat", "curtain", "fan", "device"}
_RESERVED = frozenset((
    "__proto__ prototype constructor hasOwnProperty isPrototypeOf propertyIsEnumerable "
    "toLocaleString toString valueOf __defineGetter__ __defineSetter__ __lookupGetter__ __lookupSetter__"
).split())


def require(condition: bool) -> None:
    if not condition:
        raise ValueError("invalid")


def fields(value, keys: str) -> None:
    require(type(value) is dict and value.keys() == set(keys.split()))


def key(value) -> bool:
    return (isinstance(value, str) and value not in _RESERVED
            and re.fullmatch(r"[\w-]{1,128}", value) is not None)


def _name(value, *, identifier=False):
    # Match JavaScript String.length for supplementary characters.
    require(isinstance(value, str) and 0 < len(value.encode("utf-16-le")) <= (256 if identifier else 160)
            and value == value.strip() and not (identifier and value in _RESERVED)
            and not re.search(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", value))


def _items(value, maximum, minimum=0):
    require(type(value) is list and minimum <= len(value) <= maximum)
    return value


def _index(value, items):
    require(type(value) is int and 0 <= value < len(items))


def _number(value, low=-1000, high=1000):
    require(type(value) in (int, float) and low <= value <= high and math.isfinite(value))
    return value


def _xy(value):
    for n in _items(value, 2, 2):
        _number(n)


def _grid(value):
    """Scene geometry is already rounded to four decimals by geometry.js."""
    units = round(_number(value) * 10000)
    require(units / 10000 == value)
    return units


def _cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _polygon(poly):
    """Require a simple boundary. Use exact integer orientation on the scene grid."""
    vertices = [(_grid(x), _grid(y)) for x, y in poly]
    require(len(set(vertices)) == len(vertices))
    edges = list(zip(vertices, vertices[1:] + vertices[:1]))
    area = 0
    for i, (a, b) in enumerate(edges):
        area += _cross(vertices[0], a, b)
        prev = vertices[i - 1]
        if _cross(prev, a, b) == 0:
            # Continuing straight is fine. Doubling back overlaps the last edge.
            require((a[0] - prev[0]) * (b[0] - a[0]) + (a[1] - prev[1]) * (b[1] - a[1]) > 0)
        for j in range(i + 2, len(edges)):
            if i == 0 and j == len(edges) - 1:
                continue
            c, d = edges[j]
            if (max(a[0], b[0]) < min(c[0], d[0]) or max(c[0], d[0]) < min(a[0], b[0])
                    or max(a[1], b[1]) < min(c[1], d[1]) or max(c[1], d[1]) < min(a[1], b[1])):
                continue
            # Nonadjacent walls cannot cross, touch or overlap.
            require(_cross(a, b, c) * _cross(a, b, d) > 0
                    or _cross(c, d, a) * _cross(c, d, b) > 0)
    require(area != 0)


def _contains(room, local):
    """Mirror geometry.js containsPoint, including points mounted on a wall."""
    x, y = local[0] + room["origin"][0], local[1] + room["origin"][1]
    inside = False
    b = room["poly"][-1]
    for a in room["poly"]:
        if (abs(_cross(a, b, (x, y))) < 1e-10
                and min(a[0], b[0]) - 1e-9 <= x <= max(a[0], b[0]) + 1e-9
                and min(a[1], b[1]) - 1e-9 <= y <= max(a[1], b[1]) + 1e-9):
            return True
        if ((a[1] > y) != (b[1] > y)
                and x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])):
            inside = not inside
        b = a
    return inside


def _entity(value):
    require(isinstance(value, str) and len(value) <= 255
            and re.fullmatch(r"[a-z][a-z0-9_]*\.[a-z0-9_]+", value))


def _room(room, budget):
    fields(room, "id name origin extent poly surface outdoor furniture lights points")
    _name(room["id"], identifier=True)
    _name(room["name"])
    require(room["surface"] in ("stone", "wood", "tile") and type(room["outdoor"]) is bool)
    lo, hi = room["origin"], room["extent"]
    _xy(lo)
    _xy(hi)
    poly = _items(room["poly"], 120, 3)
    budget["edges"] -= len(poly)
    require(budget["edges"] >= 0)
    for xy in poly:
        _xy(xy)
    for i, axis in enumerate(zip(*poly)):
        require(min(axis) == lo[i] < hi[i] == max(axis))
    _polygon(poly)
    for f in _items(room["furniture"], 200):
        fields(f, "type at w h rotation")
        require(f["type"] in _PIECES)
        _xy(f["at"])
        require(_contains(room, f["at"]))
        _number(f["rotation"])
        for k in ("w", "h"):
            require(0 < _number(f[k]) < 100)
    lights = _items(room["lights"], 80)
    for light in lights:
        fields(light, "type at line spots entity")
        require(light["type"] in _LAMPS)
        _xy(light["at"])
        footprint = _items(light["line"], 80) + _items(light["spots"], 80)
        require(len(footprint) <= 80)
        budget["coords"] -= len(footprint)
        for xy in footprint:
            _xy(xy)
        if light["entity"] is not None:
            _entity(light["entity"])
    seen, linked = set(), set()
    for point in _items(room["points"], 281):
        fields(point, "type at entity lightIndex")
        _entity(point["entity"])
        require(point["entity"] not in seen and point["type"] in _MARKERS)
        seen.add(point["entity"])
        if point["type"] == "heat":
            require(point["at"] is None)
        else:
            _xy(point["at"])
            require(_contains(room, point["at"]))
        link = point["lightIndex"]
        require(type(link) is int)
        if link != -1:
            _index(link, lights)
            require(link not in linked and point["type"] in _LAMPS | {"floor"})
            linked.add(link)
    budget["items"] -= len(lights) + len(room["points"]) + len(room["furniture"])
    require(min(budget.values()) >= 0)


def validate_layout(layout) -> None:
    """Accept exactly one bounded, normalized scene and its registry-relative points."""
    if layout is None:
        return
    fields(layout, "scene positions")
    raw = json.dumps(layout, allow_nan=False, ensure_ascii=False, separators=(",", ":"))
    require(len(raw.encode()) <= 300 * 1024)
    scene = layout["scene"]
    fields(scene, "id name rooms openings joins")
    _name(scene["id"], identifier=True)
    _name(scene["name"])
    rooms = _items(scene["rooms"], 90, 1)
    budget = {"edges": 1024, "coords": 6000, "items": 4000}
    for room in rooms:
        _room(room, budget)
    by_id = {r["id"]: r for r in rooms}
    require(len(by_id) == len(rooms))
    for op in _items(scene["openings"], 500):
        fields(op, "room side offset width window")
        _index(op["room"], rooms)
        require(op["side"] in ("north", "south", "east", "west") and type(op["window"]) is bool)
        room = rooms[op["room"]]
        axis = 0 if op["side"] in ("north", "south") else 1
        span = _grid(room["extent"][axis]) - _grid(room["origin"][axis])
        offset, width = _grid(op["offset"]), _grid(op["width"])
        # blueprint.js allows one 0.0001 m unit of rounding at the wall end.
        require(offset >= 0 and width > 0 and offset + width <= span + 1)
    for pair in _items(scene["joins"], 300):
        for i in _items(pair, 2, 2):
            _index(i, rooms)
        require(pair[0] != pair[1])
    positions = layout["positions"]
    require(type(positions) is dict and len(positions) <= 2000)
    for ref, point in positions.items():
        require(key(ref))
        fields(point, "room x y")
        require(point["room"] in by_id)
        room = by_id[point["room"]]
        for i, k in enumerate(("x", "y")):
            _number(point[k], 0, room["extent"][i] - room["origin"][i] + 1e-8)
        require(_contains(room, (point["x"], point["y"])))


def project(layout, visible: dict[str, str], bindings=None):
    """Strip missing/private IDs, including references carried only by light effects.

    Keys in positions already use immutable registry ids. For the scene's entity_id
    references also pin that id at publication, in case a name is later reused.
    """
    if layout is None:
        return None, {}
    refs = set(visible.values())
    pins = {}

    def permitted(entity):
        if entity not in visible or (bindings is not None and bindings.get(entity) != visible[entity]):
            return False
        pins[entity] = visible[entity]
        return True

    rooms = []
    for room in layout["scene"]["rooms"]:
        lights = [l if permitted(l["entity"]) else {**l, "entity": None} for l in room["lights"]]
        points = [p for p in room["points"] if permitted(p["entity"])]
        rooms.append({**room, "lights": lights, "points": points})
    scene = {**layout["scene"], "rooms": rooms}
    positions = {k: v for k, v in layout["positions"].items() if k in refs}
    return {"scene": scene, "positions": positions}, pins
