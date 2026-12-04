# Fire and Rice

A Settlers-like economy and logistics RTS set in Sengoku-era Japan, being
rebuilt from the simulation architecture of Serf Valley. At this point it is
the foundation only: an empty map that ticks in a worker and draws as plain
shapes.

- Design: [docs/rebuild/handoff.md](docs/rebuild/handoff.md)
- Decisions and tasks: [docs/rebuild/plan.md](docs/rebuild/plan.md)
- The code's contracts: [docs/rebuild/contracts.md](docs/rebuild/contracts.md)

## Run

```sh
pnpm install
pnpm --dir server install
pnpm dev
```

The start screen leads to the campaign, single player, multiplayer, replays
and the map editor. In a match, click or
drag to select, right-click to send, scroll to zoom, and pan with the arrow
keys or a middle-button drag.

## Check

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm smoke
```

The server's own notes are in [server/README.md](server/README.md).

## Licence

Apache 2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).
