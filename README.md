# NEXUS 8

Parked-use display for the Tesla browser. Static site. No account.

Open the site, then Weather, Briefing, or Notes. Notes stay in this browser.

To push a line to the car, edit `message.json` (`message`, `detail`, optional `id`) and commit it to `main`. The page polls that file. Optional `notifications` is an array of `{title, body}`.

The previous release is at [`/v7/`](v7/). Git tag `v7.0` and branch `cursor/v7.0-rollback-1721` are the exact tree that was live before this release.

Not in this release: a backend, device pairing, a command queue, an app registry, and remote MCP for Grok, ChatGPT, or Claude.
