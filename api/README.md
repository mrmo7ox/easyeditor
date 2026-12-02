# EasyEditor Agent API

Lets AI agents and scripts create and edit EasyEditor projects: compositions, media, text, shapes, keyframes, effects, masks, YouTube clips, frame previews and video export. The same 44 operations are available over MCP and over a local HTTP API.

Projects are the same files the desktop app uses (`Documents\EasyEditor\Projects\<projectId>\`). If the app has a project open while an agent edits it, the app reloads it automatically and says so.

## Requirements

- Node.js 20 or newer, and `npm install` in this folder.
- `npm run build` once (and after changing the editor), so `render_frame` and `export_video` can run the editor in a hidden window.
- For `import_youtube` / `probe_youtube`: `yt-dlp` and `ffmpeg` on PATH (or set `EASYEDITOR_YTDLP` / `EASYEDITOR_FFMPEG`). Keep yt-dlp up to date (`yt-dlp -U` or `pip install -U yt-dlp`); old versions get HTTP 403 from YouTube.

## Use it over MCP

Register `node api/mcp/server.js` (run from this repository) as a stdio MCP server in your MCP client.

The agent should call `get_api_guide` first. `render_frame` returns the PNG as an image so the agent can check its own work.

## Use it over HTTP

```
npm run api:http
```

- Listens on `http://127.0.0.1:47615` only (`EASYEDITOR_API_PORT` to change).
- Every request except `GET /v1/health` needs `Authorization: Bearer <token>`. The token is created on first start in `%APPDATA%\EasyEditor\agent-api\token` (or set `EASYEDITOR_API_TOKEN`).
- Requests with a browser `Origin` header or an unexpected `Host` header are refused.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/v1/health` | Liveness check |
| GET | `/v1/operations` | Every operation with its JSON Schema |
| POST | `/v1/operations/<name>` | Run an operation; JSON body is its input |

Responses are `{ "ok": true, "result": ... }` or `{ "ok": false, "error": { "code", "message" } }`.

```
curl -X POST http://127.0.0.1:47615/v1/operations/create_project ^
  -H "Authorization: Bearer %TOKEN%" -H "Content-Type: application/json" ^
  -d "{\"name\":\"Promo\"}"
```

## Operations

| Area | Operations |
| --- | --- |
| Discovery | `get_api_guide`, `list_effects`, `list_text_animations`, `list_animation_presets`, `list_layer_types` |
| Projects | `list_projects`, `create_project`, `get_project`, `rename_project`, `delete_project` |
| Compositions | `create_composition`, `update_composition`, `delete_composition`, `set_active_composition`, `add_marker` |
| Media | `import_media`, `import_psd`, `import_model`, `delete_asset`, `probe_youtube`, `import_youtube`, `add_media_layer` |
| Layers | `add_text_layer`, `add_solid_layer`, `add_shape_layer`, `add_model_layer`, `add_null_layer`, `add_adjustment_layer`, `add_camera_layer`, `update_layer`, `set_anchor_point`, `move_layer`, `duplicate_layer`, `copy_layers`, `reset_layer`, `delete_layer`, `get_layer` |
| Animation | `set_property`, `set_keyframes`, `clear_keyframes`, `apply_animation_preset` |
| Effects | `add_effect`, `update_effect`, `copy_effects`, `remove_effect`, `reorder_effects` |
| Masks | `add_mask`, `update_mask`, `remove_mask` |
| Output | `render_frame`, `export_video` (optional `metadata`: SEO tags, or `profile: "phone"` for iPhone-style QuickTime camera tags) |

Full input schemas: `GET /v1/operations`, or the MCP tool list.

Layers can be made 3D with `threeD: true` (then `positionZ`, `rotationX` and `rotationY` work with real perspective). Generators and motion effects such as `particles`, `light-leak`, `shake`, `radial-blur` and `turbulent-displace` are regular effects: find them with `list_effects`.

## Example

`api/examples/editing-pack-promo.mjs` builds a complete 16-second promo (3D keycaps, a 3D video wall, light leaks, particles, glitch text) entirely through the API:

```
node api/examples/editing-pack-promo.mjs
node api/examples/editing-pack-promo.mjs --hero my-shot.mp4 --tiles my-montage.mp4 --name "My Promo"
```

Without `--hero`/`--tiles` it downloads *Big Buck Bunny* (CC BY 3.0) with yt-dlp.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `EASYEDITOR_PROJECTS_DIR` | `Documents\EasyEditor\Projects` | Where projects live (the desktop app honors it too) |
| `EASYEDITOR_API_PORT` | `47615` | HTTP port |
| `EASYEDITOR_API_TOKEN` | generated | HTTP bearer token |
| `EASYEDITOR_API_CONFIG_DIR` | `%APPDATA%\EasyEditor\agent-api` | Where the token file is stored |
| `EASYEDITOR_ELECTRON` | repo `node_modules/electron` | Electron binary used for rendering |
| `EASYEDITOR_YTDLP`, `EASYEDITOR_FFMPEG` | `yt-dlp`, `ffmpeg` on PATH | YouTube tools |

## Good to know

- Anyone holding the HTTP token (or running the MCP server) can import any media file your user account can read, and write renders to any folder it can write to. Keep the token private.
- Last writer wins. An agent edit made while you are dragging something in the app can overwrite that change; the app reloads after every agent edit and resets undo history for that project.
- MP4/MOV exports use H.264 video. Electron cannot encode AAC, so audio in those files is Opus (plays in browsers, VLC and most editors, not in Apple QuickTime). If WebCodecs is unavailable the export falls back to WebM and the returned `outputPath` carries the real extension.
- Only download YouTube videos you own or have permission to use.

## Tests

```
npm test
```
