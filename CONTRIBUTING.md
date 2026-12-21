# Contributing to Devic Evals

Use Node 24 and Yarn Classic. Install dependencies with `yarn install --frozen-lockfile` in the root and in `frontend/`. The CLI uses Node built-ins. Follow the [quick start](README.md) to test the full service.

Run these checks from the root. Integration tests connect to a local MongoDB instance, create a randomly named database and drop it on teardown. Set `TEST_MONGO_PORT` when MongoDB listens outside port 27017.

```bash
yarn typecheck
yarn lint
yarn build
yarn test --runInBand
yarn test:e2e
yarn --cwd cli run check
yarn --cwd cli test
yarn --cwd frontend typecheck
yarn --cwd frontend lint
yarn --cwd frontend test
yarn --cwd frontend build
```

Use a feature branch and a conventional commit. Describe the behavior, compatibility and verification in a pull request. Update API.md and the skill for protocol changes. Use synthetic fixtures only. Keep credentials, private prompts and production traces out of the repository, logs and screenshots.

The [two-client quick start](README.md#management-and-client-isolation) exercises the built Nginx, REST and MCP stack. Keep the tool catalog and REST permissions in sync. Add tenant boundary tests for new entities and never use a real tenant in a fixture.
