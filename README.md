# Scibo Practice

A Science Bowl practice room for solo drills, scrimmages and individual buzzer races. The web app opens directly to a question. The footer has **Settings** and **Multiplayer**. Click the accuracy percentage or ring to pause and open **Progress**. Press Escape to return to your answer.

## Run locally

Use Node.js 20.16 or newer and Bun 1.2.18 or newer. From the repo root, run

```sh
bun install --frozen-lockfile
bun run --cwd apps/nextjs dev
```

Open [localhost on port 3000](http://localhost:3000). No account or API keys are required. Without database settings the app uses 72 starter questions and stores rooms in SQLite on the server. Open a second browser profile to test a second player.

## Practice

- Open **Settings** and expand **Questions** to choose topics, toss-ups or bonuses, answer format, and an optional sample set or round. Selecting a round enables packet order. A narrow selection can shorten the set.
- Choose **Scrimmage** to earn the original 10-point bonus for every 4-point toss-up you get right, including a short answer you correct yourself. The length and format filters apply to the toss-ups. Each bonus has its own score.
- Under **Practice**, set the selection mode, pace and length. Under **Reading**, set how questions appear. **Save drill** remembers the combination on this browser. Select a saved name to start, or use its menu to load, rename, replace or delete it.
- **Adaptive** uses recent accuracy within each topic and format, interleaves missed questions and avoids repeating a prompt in a set. **Random**, **Bookmarks** and **Missed** let you direct the session.
- **Reading mode** works with every pace. **Instant** shows the full question, **Word by word** reveals it at the selected speed and **Audio only** hides the question and the choices until review. Choose **Test audio** to check the voice and speed. For multiple choice, answer with W, X, Y or Z.
- **Buzzer** lets you buzz during the reading or within five seconds of the end. An early buzz stops the reading. Typed toss-up answers get ten seconds. Bonuses get twenty seconds after reading. **Timed** gives you fifteen seconds on toss-ups and thirty on bonuses. **Untimed** lets you take as long as you like.
- In **Audio only**, use **Repeat bonus** after the first reading to hear the entire bonus again, from the topic through the last choice. Your draft stays in place. The answer clock pauses during the replay and resumes with the time you had left. A live toss-up cannot be replayed.
- Use the bookmark beside the question to save it. **Skip** sits beside **Check answer**. Pause and keyboard shortcuts are in the upper right. After grading, **Details** shows the explanation when available and where you buzzed. An early buzz marks the last visible word or lets you replay just the audio you heard.
- When a set ends, you can **Practice again** or **Retry misses**. Expand **Scores by topic** for multi-topic sets or **Review answers** to see each solution. Longer sets start with the review closed.
- Flag damaged text, formulas, audio or keys with **Report question** in the review menu. You can optionally hide the question from future solo sets. Reports are private to this browser. In **Progress** → **Questions**, choose **Reports** to edit or export them with question IDs and sources.

## Progress

**Scores** groups accuracy and points by topic, toss-up or bonus, answer format or reading mode. Select a row to start a filtered drill. Trends compare the last ten answers with the previous ten. **Questions** starts with your three most recent answers. Use **Show more** to see older ones. Topic suggestions use recent distinct prompts, so repeatedly missing one question won’t dominate a recommendation. If your listening score trails your reading score on comparable questions, **Practice by ear** starts a five-question audio set in that topic.

Progress stays in IndexedDB in this browser. **Progress options** exports a filtered CSV or a complete JSON backup including saved drills, room presets and reports. Restore merges new entries and preserves existing corrections. If an older Scibo tab is holding the local database open, close that tab to finish the storage update.

## Keyboard shortcuts

| Key               | Action                       |
| ----------------- | ---------------------------- |
| W, X, Y, Z or 1–4 | Select an answer             |
| Enter             | Check the answer or continue |
| Space             | Buzz in                      |
| P                 | Pause solo practice          |
| ?                 | Show shortcuts               |

## Multiplayer

Choose **Teams** or **Free-for-all**, enter a name and create a room. Share the invite link or six-character code. Players can also join as spectators. In the lobby, the host can expand **Match**, **Questions**, **Reading** and **Rules** in **Settings**. Use **Save preset** to keep rules for next time. Loading a preset previews it until the host selects **Save settings**. Use **Room options** to balance teams or lock a room, and a player’s menu to assign a captain. All seated players need to be ready.

**Teams** supports four players per side, captains and substitutions. A correct toss-up earns 4 points and, in a scrimmage, the paired 10-point bonus. Only the captain submits a bonus answer. The team can exchange private suggestions during the bonus. A missed interruption can give the other side 4 points and a reread. A late miss gives the other side a fresh buzz window.

**Free-for-all** defaults to toss-ups with one buzz per player per question. After a miss the remaining players can buzz. Turn on **Earn bonuses** to give the winner the paired bonus. In bonus-only drills, players rotate. A host can opt into a 4-point deduction for missed interruptions. Only players tied for first enter sudden death. The first correct toss-up wins.

In either mode, the host can choose any of the three reading modes and let Scibo check typed answers, or moderate the match and judge spoken answers. The host can pause, settle challenges, correct rulings, adjust scores, void bad questions, export a score sheet and run a rematch. The team format draws on the [National Science Bowl rules](https://science.osti.gov/-/media/wdts/nsb/pdf/NSB-Resources/Rules2027.pdf). Configurable timing and individual play are practice features.

During play, **Match controls** opens the roster and score sheet. After a match, expand **Player stats** or **Points by topic** for the breakdown. In larger free-for-alls, the results show the top three and your own standing first. Select **Show all** to see everyone. Expand a player’s name for their stats or **Match review** for individual questions. **Room options** includes the score sheet download.

The host can choose **Practice together** to replay the questions nobody got right. The room keeps the roster and rules, starts with fresh scores and asks players to ready up again. Missed bonuses return to their original side when possible. Replayed toss-ups do not unlock extra bonuses. The host can choose **New questions** in the lobby to cancel the review.

Choose **Retry my misses** to open a solo set in a separate tab. The set includes only questions you missed in that match. Hidden questions and anything you have since answered correctly are left out. If the host starts a rematch while you are disconnected, rejoin with your saved seat to recover your results from the previous game.

### Voice

- Enable **Buzzer sound** under **Match controls** to hear a short cue on this device when someone wins a buzz. In a shared room, one device can play the sound for everyone.
- **Audio only** uses a [local English voice](./apps/nextjs/voice/README.md) running on your Scibo server. You need no speech API key or microphone. The first question can take a few seconds to prepare. The reader handles common science notation, though unusual formulas, names and PDF extraction errors can still sound wrong.
- During automatic multiplayer, everyone hears the full recording on their own device. Use headphones if you share a room. A winning buzz stops playback for everyone. The team captain or individual with the floor can request a full bonus reread.
- For untimed or timed text practice, use the speaker beside the question once the text is visible. In moderated matches, **Read aloud** plays on the moderator’s device. A complete reading starts the answer clock automatically. The moderator can also repeat a bonus for the group.
- Tap the mic inside the answer field or beside a multiple-choice question to fill an editable draft. Review it and submit explicitly. On compatible browsers, **Set up on-device English** lets you [install the local language pack](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/install_static). Tap **Start listening** separately to turn on your mic. If you choose [browser speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) without on-device support, the browser may send your audio to its provider.
- Choose **I’ll moderate** and enable blurt checks to offer players optional mic setup. Use a separate headset per player and [HTTPS or localhost](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). Players can test sensitivity privately. Scibo analyzes sound locally and sends a flag to the moderator. It never uploads mic audio to the room server. A flag cannot change the score. Nearby speakers or noise can trigger alerts, and quiet speech can be missed.
- Moderated play assumes everyone can hear the reader in person or on a separate call. The moderator recognizes buzzes and rules on answers. The app does not relay audio between devices.

See the [web app guide](./apps/nextjs/README.md) for database configuration, hosting and tests.
