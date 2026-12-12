# Sample campaigns

Run `npm run seed:campaigns` from the project root to insert six sample campaigns into the database configured by the application. This command is disabled in production.

The command uses stable IDs and insert-only upserts. Reruns skip existing samples and preserve their donations, report counts, freeze status, and review decisions. Other campaigns and user accounts are not updated or deleted. Samples start with zero contributions; no donation or blockchain transaction history is fabricated. The fictional sample beneficiary has an inactive account with a randomly generated password.

The home page and campaign directory label these records as demo campaigns. Images are representative illustrations of the cause, not documentary evidence of a beneficiary or project.

## Bundled photo sources

- Healthcare: https://images.unsplash.com/photo-1584515979956-d9f6e5d09982
- Solar power: https://images.unsplash.com/photo-1508514177221-188b1cf16e9d
- Food: https://images.unsplash.com/photo-1506484381205-f7945653044d
- Education and water: existing project images.

The new files are stored in `frontend/public/images` so campaign cards do not depend on third-party image requests.
