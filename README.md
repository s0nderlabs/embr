# embr

Trade what AI runs on.

embr lets anyone trade the daily price of AI compute (GPU-hours) on Solana by tapping one sentence, like "Lock my January H100 cost at $4.60 for 100 hours". Payouts arrive daily, fully backed, with no liquidations.

Built for the Solana Foundation Perps and Prediction Markets hackathon. Devnet only.

Status: under construction.

## Layout

- `programs/embr`: the Anchor program (Anchor 1.2.2, Solana CLI 4.1.2)
- `packages/client`: `@embr/client`, the typed client for the program and API
- `apps/`: keeper, API server, web app

## License

MIT
