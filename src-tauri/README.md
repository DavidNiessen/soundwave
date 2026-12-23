# Pictures for games installed before the monorepo

The desktop app lives in [apps/desktop](../apps/desktop). Versions up to 3.0.0 show these five
pictures in the player's Discord status and have Discord fetch them from this exact address on
`main`. Newer versions take them from a fixed commit (`apps/desktop/src-tauri/src/discord.rs`), so
this folder can go once hardly anyone plays 3.0.0 or older.
