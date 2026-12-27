# Scibo web app

The Next.js App Router serves the quiz, progress and multiplayer pages. Shared shadcn components are in [packages/ui](../../packages/ui) and use the Radix Nova preset. The UI supports keyboard input, dark mode and narrow screens.

## Development

Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run --cwd apps/nextjs dev
```

The defaults work without a database or Discord configuration. Copy [the environment example](../../.env.example) to `.env` at the repository root if you want to override them. Restart the server after changing settings.

| Environment variable                                                       | Purpose                                                                                                                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                             | Neon connection with SELECT access to the existing `question` table. Leaving it empty selects the starter packet.                                                                    |
| `ROOM_DATABASE_URL`                                                        | Writable Neon connection for temporary rooms, or a `file:` URL for SQLite on one persistent server. Defaults to `DATABASE_URL`, then a local SQLite file under `apps/nextjs/.cache`. |
| `POSTGRES_URL`                                                             | Drizzle CLI connection for separate schema management. Practice does not require this variable.                                                                                      |
| `AUTH_SECRET`, `AUTH_DISCORD_ID`, `AUTH_DISCORD_SECRET`, `BETTER_AUTH_URL` | Optional existing Discord auth endpoint. Practice sessions and progress use browser profiles.                                                                                        |

### Question bank

The practice API reads valid rows, handles either `question` or `prompt` for the prompt column and sorts multiple-choice letters W through Z. It ignores malformed rows and skips ambiguous pairings. A paired round matches source PDF without its page fragment, question number and topic. In scrimmages and **Earn bonuses**, filters apply to toss-ups so their original bonuses stay attached. In bonus-only mode filters apply to the bonuses themselves.

Keep the existing bank intact. No PDF extraction or schema push is needed. Check the column mapping before any unrelated schema migration. The repo's Drizzle definition uses `prompt` and older imports may use `question`.

### Local practice data

The solo practice endpoint returns a pool of questions. With `paired` enabled it also returns a map from each eligible toss-up ID to its paired bonus. Solo grading is local. A scrimmage records the toss-up and the earned bonus under distinct attempt IDs in the same round. Only the toss-up advances the round counter.

IndexedDB version 2 adds `reports` and `presets` to the existing `attempts`, `saved` and `hidden` stores. Backup format 1 still accepts older files without those collections or reading metadata. Reports stay local until the user exports them. A backup contains no room credentials. When another tab holds the previous version open, the storage update resumes as soon as that tab closes.

Progress totals include retries. Recommendations use recent distinct prompts. A topic suggestion requires at least five questions and two misses. A listening comparison balances question type, answer format, solo or multiplayer mode, competition and pace. It needs at least five comparable questions per side, two extra listening misses and a gap of 20 percentage points. Human readers and older answers with no recorded reading mode are excluded.

### Audio-only practice

The two audio routes require a Node.js server with CPU inference support. The [voice worker](./voice/README.md) uses a packaged Kokoro voice and the native CPU build of ONNX Runtime. The npm packages contain the model, so startup and inference need no speech service or API key. Keep the worker, model, local English math rules and native libraries in the production bundle. The Next.js tracing configuration includes them for both audio routes. Build for the platform that will run the app.

- `POST /api/practice/audio` accepts a question ID and speed. The settings preview uses a fixed sample. The server reads only the topic, question kind, format, stem and choice text. It excludes the key, explanation and pronunciation notes, which sometimes contain answers.
- `POST /api/rooms/audio` checks the seat token and current turn before and after synthesis. Automatic rooms use a shared playback timestamp, based on the actual waveform duration. A late listener joins in progress. A buzz cancels playback and a bonus reread holds the remaining answer time.
- Each server process uses one worker, a bounded queue and an in-memory cache. Simultaneous requests for the same recording share one job. Solo practice prepares the following question during review. The browser receives WAV audio and never downloads the model. Early audio buzzes keep the playback position so review can stop the recording at that point. Early text buzzes keep the last token, including intact math and answer letters.
- KaTeX and [Speech Rule Engine](https://github.com/zorkow/speech-rule-engine) convert structured formulas to speech locally. The reader uses a literal fallback for damaged TeX and separate handling for chemical notation and units. Review the source PDF when a spoken expression is unclear.

### Room storage

Use a shared Neon database for Vercel or multiple web servers. The runtime uses the Neon HTTP driver. If the room table is missing, the server creates it on first use when its role has permission. To use a runtime role restricted to SELECT, INSERT, UPDATE and DELETE on this table, provision it first with a separate schema owner.

```sql
CREATE TABLE IF NOT EXISTS scibo_practice_room (
  code text PRIMARY KEY,
  version integer NOT NULL,
  contents jsonb NOT NULL,
  expires_at bigint NOT NULL
);
```

For local use with a read-only bank, set `ROOM_DATABASE_URL=file:.cache/practice-rooms.db` after creating `apps/nextjs/.cache`, or use an absolute SQLite file path in a writable directory. The no-config local default creates its directory automatically. A file store needs one persistent server. Rooms expire after 12 hours of inactivity and expired rows are removed on the next room creation.

## How matches work

- `POST /api/rooms` handles creation, joining, long polling and commands. Browser connections use an opaque per-seat token. Only a hash is kept on the server. A code or invite link identifies the room and carries no seat token. Keep codes private and lock the room once the roster is set.
- A server-side state machine decides eligibility, deadlines, scoring and turn changes. An atomic version check resolves competing buzzes. The first valid buzz committed by the server wins. Network latency can affect races, so use this for practice.
- Current answers are visible to the moderator and during review. In word-by-word rooms, other players receive a small reading buffer. In audio-only rooms they receive no live stem or choice text. Bonus suggestions are visible to the eligible team during the bonus. Scored responses appear on the shared score sheet.
- Refreshing can recover a seat. Explicitly leaving gives up that seat. After about 25 seconds without contact, a connected member can take over hosting. In moderated play a connected spectator has priority. Play can switch to automatic reading when there is no substitute reader.
- Only committed attempts feed personal progress. Host point adjustments affect the match total. Voided questions and unanswered buzz opportunities are excluded from personal scores. A room retains one previous match for reconnections. Returning players receive only their own attempts from that match. Clearing local progress records the time so reconnecting cannot reimport those results.
- Shared review builds a new deck from non-void questions that nobody answered correctly. It preserves the original bonuses as separate turns. Ready checks and scores reset. Active and queued review questions are withheld from reconnect history until graded.
- The complete score sheet is available before rematching. Team ties can add up to five fresh toss-ups at a time. Individual ties use sudden death. Tiebreaks retain the topic and format and can draw from other rounds. The combined limit is 60 rounds.
- See the [player guide](../../README.md) for modes, shortcuts and microphone privacy.

## Verification

```sh
bun run test
bun run --cwd apps/nextjs typecheck
bun run --cwd apps/nextjs lint
bun run build
bun run --cwd apps/nextjs start
```

For browser tests, stop any development server that shares the same `.next` directory. Install Chromium once, then run the production browser suite.

```sh
cd apps/nextjs
bun run playwright install chromium
bun run test:e2e
```

The browser suite starts an isolated server on port 3219 with the starter bank and an in-memory room database. To rerun tests against an existing build, run `bun run playwright test` in this directory.

For Chromium, Firefox and WebKit together, install all three with `bun run playwright install` and run `bun run playwright test --browser all` against the build. The browser tests play real locally synthesized recordings, check pause and buzz behavior, and verify synchronized bonus rereads in two browsers. Microphone input and recognition events are simulated. Firefox and WebKit need a working audio output, which can be a virtual device on a headless machine.
