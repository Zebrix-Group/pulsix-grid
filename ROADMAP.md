# Pulsix Grid roadmap

## Mission

> To build an open, collaborative digital twin of the electrical grid and the built environment, empowering anyone to understand, simulate and improve how the world generates, distributes and consumes energy.

A facilities engineer should be able to find a building, check its meter coverage, replay a peak day alongside regional conditions and test what would change with a different cooling schedule. A researcher should be able to repeat the experiment using a fictional building and public data.

[Explore Texas](https://pulsixenergy.ai/grid/map) · [Browse milestones](https://github.com/Zebrix-Group/pulsix-grid/milestones) · [Contributor guide](CONTRIBUTING.md) · [Join Discord](https://discord.gg/Z3UUyvvk7K)

## Regional preview

The first Phase 4 regional adapter, [MISO](MISO.md), is [live](https://pulsixenergy.ai/grid/map/?region=miso). It combines a 15-state context map with MISO plants, hub prices, system observations, forecasts, weather and synthetic buildings. [SPP](SPP.md) is [live](https://pulsixenergy.ai/grid/map/?region=spp) with a 17-state context map, paired eastern and western reports and three hub prices. The [national preview](NATIONAL.md) adds a Lower 48 comparison, seven independent market toggles and hourly EIA reports for PJM, CAISO, NYISO and ISO-NE. The [direct market reports preview](DIRECT.md) adds CAISO and NYISO pricing and reserve reports, delayed ISO-NE prices and local adapters for PJM and ISO-NE. Authenticated feeds still require live validation. Remaining work includes provider review, cross-instance caching, mobile performance and verified territory boundaries.

## Seven phases

These are planning targets measured from the Texas launch. Timing depends on contributors, engineering capacity, data availability and permission to redistribute each source.

| Phase | Target | What people should be able to do |
| --- | --- | --- |
| 1 · Texas | Launched | Explore mapped infrastructure, inspect timestamped ERCOT observations, try synthetic building twins and join the project on GitHub or Discord. |
| [2 · Developer platform](https://github.com/Zebrix-Group/pulsix-grid/milestone/1) | In progress · first 30 days | Use the plugin SDK, import a local CSV, validate a building against a versioned schema and follow a tested contributor tutorial. |
| [3 · Simulation](https://github.com/Zebrix-Group/pulsix-grid/milestone/2) | 60–90 days | Replay a historical day, add weather and compare an EnergyPlus scenario with a baseline. |
| [4 · National expansion](https://github.com/Zebrix-Group/pulsix-grid/milestone/3) | 3–6 months | Add another ISO or RTO and state infrastructure. Switch regions while preserving local clocks, units and source attribution. |
| [5 · Grid intelligence](https://github.com/Zebrix-Group/pulsix-grid/milestone/4) | 6–12 months | Compare forecasts and graph models against public benchmarks. Query public observations through a read-only Model Context Protocol (MCP) interface. |
| 6 · Distributed energy | 12–18 months | Model solar, batteries and flexible loads across portfolios. Validate flexibility estimates against held-out observations and report uncertainty. |
| 7 · National digital twin | 18–36+ months | Run reproducible, interoperable simulations across regions and buildings with a documented exchange format, provenance and limits on coverage. |

## Contribute to Phase 2

Start with an issue and comment there to coordinate. A pull request can address just one acceptance criterion if the scope is agreed in the issue.

- **First contributions** — [write a five-minute walkthrough](https://github.com/Zebrix-Group/pulsix-grid/issues/4), [make intervals keyboard accessible](https://github.com/Zebrix-Group/pulsix-grid/issues/1) or [show transmission voltage coverage](https://github.com/Zebrix-Group/pulsix-grid/issues/2).
- **Building models** — [specify the Pulsix Grid Twin Standard v1](https://github.com/Zebrix-Group/pulsix-grid/issues/5) for geometry and modeled series. Keep owner-specific files outside the repository.
- **Plugin SDK** — [build a sample map layer](https://github.com/Zebrix-Group/pulsix-grid/issues/6) and [extend interval imports to Green Button](https://github.com/Zebrix-Group/pulsix-grid/issues/8).
- **Meter workflow** — [preview local CSV coverage](https://github.com/Zebrix-Group/pulsix-grid/issues/3), then [let owners bind a channel to a building](https://github.com/Zebrix-Group/pulsix-grid/issues/7) only after review.

Phase 2 is ready when someone can follow the docs from a fresh clone, add a layer, validate a synthetic building, preview intervals and explicitly associate a complete channel locally. The examples and automated tests should work without a utility account.

## Research and regional projects

- Reconstruct a peak day with [historical ERCOT intervals](https://github.com/Zebrix-Group/pulsix-grid/issues/9) and [local weather](https://github.com/Zebrix-Group/pulsix-grid/issues/10). Add wind, solar irradiance and storms after temperature.
- Start a community model library with a [synthetic EnergyPlus office](https://github.com/Zebrix-Group/pulsix-grid/issues/11), then add homes, schools and industrial buildings. Use OpenUSD for spatial context and keep the simulation inputs independently reproducible.
- Test [another market clock](https://github.com/Zebrix-Group/pulsix-grid/issues/12) before generalizing the Texas adapter. Document where we lack coverage.
- Launch a [public forecasting challenge](https://github.com/Zebrix-Group/pulsix-grid/issues/13) for universities and engineers. Make [public observations available to assistants](https://github.com/Zebrix-Group/pulsix-grid/issues/14) with sources and freshness.

## Rules for every phase

1. Label observations **measured**, **estimated**, **inferred** or **simulated**. Retain the source, units, interval convention, timestamps and quality flags. Identify synthetic examples throughout. Missing data stays missing.
2. Distinguish mapped infrastructure, market boundaries and verified electrical connections. A nearby line cannot establish a feeder assignment or live flow.
3. Keep the reusable viewer, schemas, adapters, examples and tests open under the [MIT license](LICENSE). Track data licenses and attribution separately.
4. Keep private meters, model files, authentication and customer connectors under the owner's control. See the [provider contract](OPEN_SOURCE.md#provider-contract-v1). The public viewer is read-only. Operating equipment or transacting in markets requires a separate authorized system.
