# Contributing

Thanks for looking. This is a small project run by one student, so replies may take a few days.

**Found a bug or a score that looks wrong?** [Open an issue](https://github.com/DV1277/clipchain/issues). For a score, include the clip ID and what you expected. Do not attach the clip if it shows other people.

**Found a security problem?** Please do not open a public issue. See [docs/SECURITY.md](docs/SECURITY.md#reporting-a-problem).

## Making a change

1. For anything bigger than a small fix, open an issue first so we can agree on it.
2. Set up the project with the [README quick start](README.md#quick-start).
3. Keep changes small and focused. Add a test if you change behaviour in the backend or the program.
4. Run `npm test` and `npm run build` from the repo root.
5. Open a pull request that says what changed and why.

## Ground rules

- Settings live in `backend/src/config.js`. If you add one, add it to `backend/.env.example` too.
- The bounty formula exists twice, in `backend/src/payout/formula.js` and in the Anchor program. Change both or neither.
- Never commit keys, `.env` files or other people's clips.
- Do not document something as working until it works.

By contributing, you agree that your work is released under the [MIT licence](LICENSE).
