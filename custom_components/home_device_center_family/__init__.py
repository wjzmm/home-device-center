# SPDX-License-Identifier: Apache-2.0
"""Register the public sign-in shells and administrator panel in Home Assistant."""

from __future__ import annotations

from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from . import enrollment, health, household
from .const import APP_URL, DOMAIN, ELEMENT_NAME, PANEL_PATH, STATIC_URL

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

ASSETS = Path(__file__).parent / "frontend"
PAGES = Path(__file__).parent / "pages"


def _app_ready() -> bool:
    """Reject partial installs before registering any permanent URL."""
    assets = ("panel.js", "resident-main.js", "resident.css", "resident-auth.js",
              "resident-session.js", "resident-home.js", "resident-model.js",
              "resident-map.js", "resident-socket.js", "vendor-sha256.js",
              "resident-sharing.js", "resident-enroll.js", "resident-health.js", "resident-qr.js", "vendor-qr.js", "resident-join.js", "resident-personal.js", "resident-capabilities.js")
    return all((ASSETS / name).is_file() for name in assets) and all(
        (PAGES / name).is_file() for name in ("admin.html", "index.html")
    )


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register code-only static assets once per HA process, not on entry reload."""
    if not await hass.async_add_executor_job(_app_ready):
        raise ConfigEntryError("Home Device Center is missing web files")

    # HA cannot unregister a static directory. Serve only the bundled public files
    # under this version's URL. Device data comes from the signed-in HA session.
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(STATIC_URL, str(ASSETS), cache_headers=False),
            StaticPathConfig(f"{APP_URL}/index.html", str(PAGES / "index.html"), cache_headers=False),
            StaticPathConfig(f"{APP_URL}/admin.html", str(PAGES / "admin.html"), cache_headers=False),
        ]
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Add one admin-only panel without taking over an existing route."""
    if frontend.async_panel_exists(hass, PANEL_PATH):
        raise ConfigEntryError("The /home-device-family panel path is already in use")

    language = (hass.config.language or "en").lower()
    await household.async_setup(hass)
    try:
        await enrollment.async_setup(hass)
        await health.async_setup(hass)
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=PANEL_PATH,
            webcomponent_name=ELEMENT_NAME,
            sidebar_title="家庭中心" if language.startswith("zh") else "Family Home",
            sidebar_icon="mdi:devices",
            module_url=f"{STATIC_URL}/panel.js",
            require_admin=True,
            embed_iframe=False,
            trust_external=False,
        )
    except BaseException:
        await health.async_unload(hass)
        await enrollment.async_unload(hass)
        await household.async_unload(hass)
        raise
    # Removal is by URL only. Retain the actual panel so that unloading this
    # integration can never remove a replacement registered by another owner.
    entry.runtime_data = hass.data[frontend.DATA_PANELS][PANEL_PATH]
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove only the panel created by this entry."""
    await health.async_unload(hass)
    await enrollment.async_unload(hass)
    await household.async_unload(hass)
    current = hass.data.get(frontend.DATA_PANELS, {}).get(PANEL_PATH)
    if current is not None and current is entry.runtime_data:
        frontend.async_remove_panel(hass, PANEL_PATH)
    return True
