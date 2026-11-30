# Use the locally installed Claude Code CLI

Btalalos can use your Claude subscription through a small host bridge, the same way it uses Codex (see [codex-cli.md](codex-cli.md)). The Docker container sends its usual OpenAI-compatible requests to the bridge, which runs `claude -p`. No Anthropic API key is needed. Inference uses your Claude subscription limits.

The bridge binds only to `127.0.0.1:8790`. Docker Desktop on Linux reaches it through `host.docker.internal`. With Docker Engine and the host-network overlay from the [installation guide](installation.md), use `http://127.0.0.1:8790/v1`.

## The `claude-personal` command

The bridge, the application worker and the host companion run `claude-personal` by default. An interactive shell alias is not visible to these services, so install the executable wrapper from this repository:

```bash
ln -sf "$PWD/scripts/claude-personal" "$HOME/.local/bin/claude-personal"
claude-personal auth status --text
```

The wrapper runs `claude` with `CLAUDE_CONFIG_DIR=$HOME/.claude-personal`, unless `CLAUDE_CONFIG_DIR` is already set. To use another command, set `DOSSIER_CLAUDE_BIN` to its absolute path. The services' `PATH` must contain the directories of both `claude-personal` and `claude`.

## Choose the Claude profile

**Settings → AI provider → Claude profile** picks the Claude Code account for every Claude call on the host: preparation, research, browser AI and this bridge. A profile is a config directory in your home directory: `~/.claude` is `default`, `~/.claude-work` is `work`. The host companion lists them with their sign-in state.

**Service default** keeps each service on its own `CLAUDE_CONFIG_DIR`, which is `~/.claude-personal` through the wrapper. To sign in to another profile:

```bash
CLAUDE_CONFIG_DIR=~/.claude-work claude auth login
```

The app sends the profile name to the bridge in the `x-claude-profile` header. It sends that header to any OpenAI-compatible server while a profile is chosen; it contains only the name.

## Start the bridge

Use Node.js 22 or later on the host. Create `~/.config/dossier-claude-bridge.env` with permissions `600`:

```dotenv
DOSSIER_CLAUDE_BRIDGE_TOKEN=REPLACE_WITH_A_RANDOM_LOCAL_TOKEN
DOSSIER_CLAUDE_BIN=/home/YOUR_USER/.local/bin/claude-personal
DOSSIER_CLAUDE_BRIDGE_SCRIPT=/absolute/path/to/dossier/scripts/claude-bridge.mjs
PATH=/directory/containing/node:/usr/local/bin:/usr/bin:/bin
```

Generate the token with `openssl rand -hex 32`. It is a local shared secret, not an Anthropic API key. Start in the foreground from the repository root:

```bash
node --env-file="$HOME/.config/dossier-claude-bridge.env" scripts/claude-bridge.mjs
```

The bridge checks that Claude Code is signed in with a subscription (`auth status`) before listening. `DOSSIER_CLAUDE_BRIDGE_PORT` (8790) and `DOSSIER_CLAUDE_TIMEOUT_SECONDS` (300) override the port and timeout. For persistent operation:

```bash
cp scripts/dossier-claude-bridge.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now dossier-claude-bridge.service
```

## Connect Btalalos

In **Settings → AI provider**, select **OpenAI-compatible** and enter:

| Field | Value |
| --- | --- |
| Server address | `http://host.docker.internal:8790/v1` |
| Model | `fable`, `opus`, `sonnet` or `haiku` |
| Thinking effort | Low, Medium or High |
| API key | The local bridge token |

Set `DOSSIER_AI_TIMEOUT_SECONDS=300` in the deployment `.env`, recreate the app container, and press **Test connection**.

## Supported behavior

- `GET /v1/models` lists the model aliases `fable`, `opus`, `sonnet` and `haiku`, each with Low, Medium and High thinking. The CLI resolves each alias to the latest model of that family. The list is fixed: the CLI has no model-list command, and the list is not an entitlement check.
- `POST /v1/chat/completions` accepts the same requests as the Codex bridge: ordered `system`, `user` and `assistant` text messages, an optional JSON schema, `temperature` (accepted, not forwarded), and `max_tokens` (an approximate length instruction). Streaming, tools and images are rejected.
- System messages become `--system-prompt`. JSON schemas go through `--json-schema` and the answer is the CLI's `structured_output`.
- Each call is a new session without persistence. Claude Code runs with no tools, no MCP servers, no settings files, no slash commands and in a private temporary directory.
- API keys (`ANTHROPIC_*`), `CLAUDE_CODE_USE_*`, the bridge token and database credentials are not passed to the CLI, so it always uses the signed-in subscription. Prompts and raw CLI output are not logged.
- Three requests can run at once. Timeout, disconnection and shutdown stop the CLI process group.
- Error codes start with `claude_` (`claude_auth_required`, `claude_quota`, `claude_model`, `claude_context`, `claude_busy`, `claude_timeout`, ...). Btalalos shows a matching message.

If the login expires, run `CLAUDE_CONFIG_DIR=~/.claude-<profile> claude auth login` on the host for the chosen profile, or `claude-personal auth login` for the service default.

## Tests

```bash
node --test scripts/claude-bridge.test.mjs
```

The tests use a stub executable and temporary localhost ports, not your Claude account.
