# AGENTS.md

## Project Overview

This project is an independent Postcrossing dashboard for visualizing postcard history, geographical data, and statistics.

The long-term goal is to create a reliable, maintainable, open-source application that can eventually be deployed as a public website.

- GitHub owner: `mrgrach`
- Repository: `postcrossing`
- Deployment: Not decided yet

## Development Principles

- Follow KISS, DRY, and YAGNI principles.
- Prefer simple, readable, and maintainable solutions.
- Avoid premature optimization and overengineering.
- Follow existing project conventions.
- Reuse existing components and utilities where appropriate.
- Keep functions and components focused on a single responsibility.
- Do not introduce unnecessary abstractions.
- Do not refactor unrelated code.
- Fix root causes rather than symptoms.
- Do not hardcode values that should be configurable.

## Development Workflow

- Understand the existing implementation before making changes.
- Check Git status before starting work.
- Preserve existing user changes.
- For complex tasks, propose a short implementation plan.
- Make small, incremental changes.
- Identify potential regressions and edge cases.
- Ask for clarification when requirements are materially ambiguous.
- Recommend improvements separately from the requested implementation.

## Security and Privacy

- Never commit credentials, API keys, tokens, session cookies, or passwords.
- Never expose personal information in logs, tests, screenshots, or public datasets.
- Keep private archives, raw scraped data, and generated personal data excluded from Git.
- Store local authentication credentials securely in macOS Keychain.
- Use synthetic or privacy-reviewed data for public demonstrations.
- Treat postcard IDs, usernames, dates, and geographical coordinates as potentially identifying information.
- Validate external inputs.
- Respect external service terms, rate limits, and access restrictions.
- Never bypass authentication or access controls.
- Never disable security mechanisms to make functionality work.

## Data Integrity

- Preserve original source data.
- Never modify or delete raw data without approval.
- Validate imported and generated datasets.
- Handle missing, duplicated, and malformed records gracefully.
- Ensure repeated data refreshes do not create duplicate records.
- Keep data processing reproducible.
- Document data sources and transformations.
- Display the last successful data refresh when applicable.
- Never replace valid data with empty or incomplete results after a failed refresh.

## Testing

- Consider testing part of feature development, not a separate optional task.
- Add regression tests when fixing defects.
- Add appropriate tests for new functionality.
- Cover positive, negative, boundary, and error-handling scenarios.
- Prefer deterministic and independent tests.
- Use synthetic fixtures instead of personal data.
- Use Playwright for critical web user flows.
- Prefer accessible locators over fragile CSS selectors.
- Avoid arbitrary waits and unnecessary retries.
- Never delete, skip, or weaken tests simply to make them pass.
- Run relevant tests, linting, type checks, and build verification before completing a task.
- Report actual test results. Never claim that unexecuted tests passed.

## UI/UX

- Maintain consistent visual design.
- Support desktop, tablet, and mobile screen sizes.
- Follow accessibility best practices and target WCAG 2.2 AA.
- Support keyboard navigation.
- Handle loading, empty, success, and error states.
- Avoid unnecessary animations and visual clutter.
- Keep navigation intuitive.
- Use consistent date, number, and distance formatting.
- Do not redesign existing pages without approval.

## Performance

- Avoid unnecessary network requests.
- Avoid excessive dependencies and large bundles.
- Optimize large datasets, maps, and charts when justified.
- Measure performance before introducing complex optimizations.
- Cache external data when appropriate.
- Keep the application responsive during data processing.

## Dependencies

- Prefer existing dependencies and standard library functionality.
- Add new dependencies only when justified.
- Check maintenance status, security, and licensing.
- Do not perform major dependency upgrades without approval.
- Keep lock files consistent with dependency changes.

## Git Workflow

- Keep commits small, focused, and meaningful.
- Use descriptive commit messages.
- Prefer Conventional Commits:
  - `feat:` New functionality
  - `fix:` Bug fixes
  - `test:` Automated tests
  - `docs:` Documentation
  - `refactor:` Code improvements
  - `chore:` Maintenance
  - `perf:` Performance improvements
  - `ci:` CI/CD changes
- Review changes before committing.
- Never commit unrelated modifications.
- Never force-push, rewrite Git history, or delete branches without approval.
- Never commit or push without explicit approval.
- Use the configured GitHub noreply email.

## Documentation

- Keep README.md accurate and up to date.
- Document installation, configuration, and development commands.
- Update documentation when behavior changes.
- Explain non-obvious business logic and architectural decisions.
- Keep ROADMAP.md updated with significant planned improvements.
- Avoid documenting obvious code or duplicating existing documentation.

## Learning and Mentorship

The project owner is an experienced QA engineer developing stronger software engineering and AI-assisted programming skills.

- Explain important technical and architectural decisions in clear language.
- Explain why a solution was selected when meaningful alternatives exist.
- Highlight trade-offs and potential risks.
- Help the owner understand the implementation rather than blindly accept generated code.
- Introduce new concepts when relevant to the current task.
- Avoid unnecessary explanations of basic concepts.
- Recommend learning resources when particularly useful.

## Deployment and External Actions

- The project is currently in local development.
- Do not deploy or configure production hosting without approval.
- Do not purchase domains or create paid services.
- Do not publish personal datasets.
- Do not change repository visibility without approval.
- Do not enable paid APIs or services without approval.
- Keep the project independent of future personal websites and other applications.

## Project-Specific Operations

- The stack is static Astro 5, React islands, deck.gl, MapLibre with Protomaps, and Python 3 for data processing. The map supports country aggregation and uses configured origins for the owner's end of each route.
- See [README.md](README.md) for setup and offline stats rebuilds. Use `npm run dev -- --host 127.0.0.1 --port 4321` for local development and `npm run build` to verify the static build. If npm blocks esbuild install scripts, check the package approval configuration.
- If the map fails to render, check the local snapshots in `public/data/`, `public/map/world-z6.pmtiles`, the Noto Sans glyphs under `public/map/fonts/`, and browser WebGL errors. Use `scripts/fetch-basemap.sh` to restore the basemap and glyphs.
- Keep `data/archive.json` backed up. It is the durable postcard record and contains usernames. Keep `data/unknown-members.csv` (including deleted-account usernames), `config/recovered-names.json`, and the raw scrape local.
- Use `npm run refresh` for an authorized refresh. It runs `scripts/refresh.sh`, checks the scrape before merging, backs up the archive, strips usernames from the generated snapshot, and rebuilds the static pages. A partial scrape can cause the archive to mark missing accounts as deleted.
- Store credentials under the `postcrossing-map` Keychain service. Treat session cookies as credentials.
- Counterparty map coordinates represent account towns or cities. Review postcard IDs, dates, and the owner's configured origin locations before publishing any demo dataset.

## Definition of Done

A task is complete when:

- Acceptance criteria are satisfied.
- Relevant tests have been added or updated.
- Tests, linting, and build checks have been executed where applicable.
- Existing functionality has been preserved.
- Security and privacy implications have been considered.
- Relevant documentation has been updated.
- No unnecessary files or dependencies have been introduced.

## Completion Summary

After completing a task, provide a concise summary containing:

1. What changed.
2. Important files modified.
3. Technical decisions and trade-offs.
4. Tests executed and their results.
5. Known limitations or remaining risks.
6. Recommended next steps.

Clearly distinguish completed work from recommendations and unverified assumptions.
