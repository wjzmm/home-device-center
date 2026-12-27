# SPDX-License-Identifier: Apache-2.0
"""Local, credential-free confirmation of panel registration."""

from __future__ import annotations

from typing import Any

from homeassistant import config_entries
from homeassistant.components import frontend

from .const import DOMAIN, PANEL_PATH


class HomeDeviceCenterConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """The manifest's single_config_entry flag also guards parallel flows."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Request consent to create the panel only."""
        if self._async_current_entries():
            return self.async_abort(reason="already_configured")
        if frontend.async_panel_exists(self.hass, PANEL_PATH):
            return self.async_abort(reason="panel_conflict")
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="Home Device Center Family", data={})
