# AgentBuff

**给每个 AI 加个 Buff。**

AgentBuff is a cross-agent prompt enhancement product. Its first feature is prompt improvement, intended to clarify requests and reduce avoidable rework.


## Current milestone

The first implementation slice now includes the shared core, a request-clarification Skill, and a local DSH adapter:

```text
agentbuff/
└── packages/
    └── core/       @agentbuff/core — shared optimization logic
└── skills/
    └── prompt-improver/ — context-aware request clarification
└── dsh/            — local DSH plugin bundle (adapter implementation)
```

The core is framework-agnostic and has no runtime dependencies. The DSH adapter uses the host session's configured model and exposes an in-composer optimize button with undo; platform-specific validation is still in progress. Other surfaces remain planned.

## Planned surfaces

All three surfaces use the same core:

| Surface | Purpose |
|---|---|
| Native plugin | In-input button, direct replacement, one-click undo; best experience |
| Floating window | Cross-agent fallback for agents without a composer API |
| Skill | Lightweight compatibility; manual or adapter-triggered use, with a visible notice |

## Current behavior

The DSH adapter uses the model selected in the current session. It optimizes text only; composer attachments are not provided to the optimizer. Optimization never sends the draft automatically. Review the result before sending it.

## Commands

```bash
cd agentbuff
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

See [`packages/core/README.md`](packages/core/README.md) for the API, rules, and limitations.

Product/UI lessons from the first DSH integration are recorded in [`LESSONS.md`](LESSONS.md).
Reusable action-subject rules are documented in [`docs/ACTOR_PRESERVATION.md`](docs/ACTOR_PRESERVATION.md).

## Next steps

1. Validate the DSH adapter in a fresh session and finish pending implementation checks.
2. Connect the Skill through DSH's supported skill/provider surface and verify auto-trigger rates.
3. Add the iterative draft and evaluation UI after the first single-round path is usable.
4. Floating window: global hotkey and clipboard flow for Codex, QwenWork personal, and other agents.
5. QwenWork enterprise adapter: confirm plugin SDK permissions before committing to composer integration.

Estimates in the core are deliberately qualitative until real benchmarks and platform usage data exist.

## License and distribution

This project is distributed under the MIT License. See [LICENSE](LICENSE).
