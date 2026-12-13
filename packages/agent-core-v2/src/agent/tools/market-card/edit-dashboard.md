Read and modify a dashboard explicitly assigned to this conversation. You cannot use this tool on other dashboards. Call action=read first; use the returned revision as expected_revision on each write. A conflict requires reading again and preserving the user's intervening changes.

Modify the selected existing widget rather than duplicating it. A widget-scoped request only grants access to that widget. Use update_widget with its widget_id, title/kind and the config fields you are changing. Use add_widget only when the user requested another card. Preserve securities not involved in the request. Canonical securities use sh600519, sz300750, hk00700, usAAPL; never invent prices. Built-in kinds are indices, watchlist, candles, heatmap, clock, note, todo and html.

HTML widgets support inline HTML, CSS, SVG and classic JavaScript against an isolated DOM. Use DOM events and text/attribute updates; Canvas, layout measurements, browser navigation, external assets, modules and direct network are unavailable. Use window.dashboard, bridge version 1:

- `await dashboard.readState()` returns the widget's saved state. Treat empty/missing values explicitly.
- `await dashboard.saveState({...})` saves JSON state and resolves only after the host confirms persistence. Show success after this promise resolves; show an error if it rejects.
- `await dashboard.quotes()` returns quotes for the widget's configured symbols. Display actual source times and distinguish null data from zero.
- `await dashboard.readSlot('slot_id')` reads a configured, authorized data slot.
- `await dashboard.submit('slot_id')` requests execution of an explicitly bound task and returns a run identifier, not a successful business result.
- `dashboard.config` contains the saved widget configuration.

Use buttons and inputs for interaction and semantic HTML so users can select elements for further changes. Do not navigate, access parent DOM, create frames/popups, use cookies, read credentials or local files directly. The host controls all capabilities. Keep code self-contained and validate generated JavaScript before publishing. Failed publication preserves the current widget. `rollback_widget` restores its previous configuration.

For local file or task data, request an explicit user-selected binding in the dashboard editor; do not guess paths or silently grant access. Public quote slots may use configured securities. Background updates require a user-requested scheduled task through the existing task tools; page refresh is not background scheduling.
