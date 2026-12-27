# Contribute to Pulsix Grid

Start with a [small issue](https://github.com/Zebrix-Group/pulsix-grid/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or the [roadmap](ROADMAP.md). For a new data provider or a large design change, describe the user, the outcome, example inputs and how you would test it in an issue first.

## Community

[Join the Pulsix AI Discord](https://discord.gg/Z3UUyvvk7K). The public invite lands in **#welcome**. For access to the private development, data and review channels, request the **Grid Contributor** role in **#help** and include a public issue or pull request link. Maintainers assign access manually. Keep decisions and reproduction steps on GitHub so anyone can participate without Discord.

## Contribute a layer

Follow the [layer SDK walkthrough](LAYERS.md). You can try a JSON point, line or polygon layer locally before proposing a bundled example or a live adapter.

## Local development

1. Fork the project and make a branch. Install Python 3.13, uv and Node 24.
2. Follow the [README](README.md) to run the map. For a frontend change run `npm run build` after editing. Use `python server.py --demo` for reproducible synthetic meters.
3. Run the checks below. Unit tests work without downloading Texas geography or contacting utility providers.

```sh
npm ci
npm test
npm run build
uv run --locked --group build ruff check .
uv run --locked --group build ruff format --check .
uv run --locked --group build pytest -q
```

## What makes a good pull request

- Describe the problem, approach and checks. For a UI change include desktop and narrow-screen examples using public or synthetic data. Check keyboard focus, text contrast and both themes.
- Write a regression test for missing, stale or malformed inputs. Use small generated fixtures. Explain what a blank value means. Keep instantaneous power, interval energy, modeled results and measured data distinct.
- For data changes include the provider, original URL, retrieval date, units, time zone, interval semantics, quality indicators, redistribution terms and attribution. Avoid scraping on every request. Use stable identifiers. Preserve source timestamps and corrections.
- Keep provider credentials, user addresses, customer models, usage exports, logs, tokens and generated datasets out of the repository, screenshots and issues. Never submit utility control commands. A nearby asset alone cannot establish electrical service or actual power flow.
- Submit one focused pull request against main. Explain any changes to dependencies. Maintainers may request tests or source documentation. Deployment is a separate maintainer decision.

By submitting code, you agree to license your contribution under the project's [MIT License](LICENSE). Only contribute work you have permission to share. Be respectful, focus discussion on evidence and help new contributors reproduce the result.
