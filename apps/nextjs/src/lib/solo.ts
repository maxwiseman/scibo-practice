import type { Attempt, Profile, Settings } from "./progress";
import type { Question, Topic } from "./questions";
import { uniqueId } from "./id";
import {
  candidates,
  chooseNext,
  defaultSettings,
  matchMisses,
} from "./progress";
import { allTopics, promptKey, readingLength, readThrough } from "./questions";
import { readingMode, readingSpeed } from "./reading";

export interface Run {
  id: string;
  settings: Settings;
  starter: boolean;
  pool: Question[];
  bonuses?: Record<string, Question>;
  buzzOffset?: number;
  buzzWord?: number;
  current: Question;
  index: number;
  limit: number;
  started: number;
  response: string;
  buzz?: number;
  readingDone?: number;
  repeatStarted?: number;
  pause?: number;
  finished?: boolean;
}

const runKey = "scibo.run.v1";
const settingsKey = "scibo.settings.v1";

export function storeRun(run: Run | null, cleared = 0) {
  try {
    if (!run) sessionStorage.removeItem(runKey);
    else sessionStorage.setItem(runKey, JSON.stringify({ ...run, cleared }));
  } catch {
    /* Practice still works with session storage disabled. */
  }
}

export function rememberFilters(settings: Settings) {
  try {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
  } catch {
    /* optional */
  }
}

export function launch(
  params: Pick<URLSearchParams, "get" | "has">,
  profile?: Profile,
  cleared = 0,
) {
  let saved = defaultSettings;
  try {
    const settings = JSON.parse(
      localStorage.getItem(settingsKey) ?? "null",
    ) as Settings | null;
    if (settings?.topics.length && settings.length > 0) saved = settings;
  } catch {
    /* Storage is optional. */
  }
  if (params.has("drill")) {
    const { speed, reading, clock, readAloud } = saved;
    const settings = { ...defaultSettings, speed, reading, clock, readAloud };
    const topic = params.get("topic") as Topic;
    const mode = params.get("drill");
    const kind = params.get("kind");
    const format = params.get("format");
    if (allTopics.includes(topic)) settings.topics = [topic];
    if (mode === "saved" || mode === "missed" || mode === "shuffle")
      settings.mode = mode;
    if (kind === "bonus" || kind === "tossup") settings.kind = kind;
    if (format === "shortAnswer" || format === "multipleChoice")
      settings.format = format;
    const readingChoice = params.get("reading");
    if (
      readingChoice === "audio" ||
      readingChoice === "instant" ||
      readingChoice === "words"
    )
      settings.reading = readingChoice;
    if (params.get("length") === "5") settings.length = 5;
    const match = params.get("match");
    const player = params.get("player");
    if (mode === "missed" && match && player && profile)
      return {
        run: null,
        settings,
        retry: matchMisses(profile, match, player),
      };
    return { run: null, settings };
  }
  try {
    const run = JSON.parse(sessionStorage.getItem(runKey) ?? "null") as
      | (Run & { cleared?: number })
      | null;
    // Runs saved before the clear marker was added have only a start time.
    if (
      run?.current.id &&
      run.pool.length &&
      (run.cleared === undefined
        ? run.started > cleared
        : run.cleared === cleared)
    )
      return { run, settings: run.settings };
  } catch {
    /* A stale or unavailable cache should never block a set. */
  }
  return { run: null, settings: saved };
}

export interface Selection {
  pool: Question[];
  bonuses?: Record<string, Question>;
  starter: boolean;
}

// Fingerprint just the fields that affect what the server can send. Changing
// pace, voice speed or set length reuses the selection in the open dialog.
export function poolRequest(
  { topics, format, kind, packet, paired, mode }: Settings,
  hidden: Question[],
) {
  if (mode === "saved" || mode === "missed") return null;
  return JSON.stringify({
    topics,
    format,
    kind,
    packet,
    paired,
    exclude: hidden.slice(-300).map((q) => q.id),
  });
}

export async function loadPool(body: string, signal: AbortSignal) {
  const response = await fetch("/api/practice", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body,
  });
  if (!response.ok)
    throw new Error(
      "Couldn’t load your questions. Check your connection and try again.",
    );
  const { questions, starter, bonuses } = (await response.json()) as {
    questions: Question[];
    starter: boolean;
    bonuses?: Record<string, Question>;
  };
  return { pool: questions, starter, bonuses };
}

export function selectPool(
  selection: Selection,
  settings: Settings,
  profile: Profile,
): Selection {
  const pool = candidates(selection.pool, settings, profile);
  if (!settings.paired) return { pool, starter: selection.starter };
  const bonuses: Record<string, Question> = {};
  const hidden = new Set(profile.hidden.map(promptKey));
  const paired = pool.filter((q) => {
    const bonus = selection.bonuses?.[q.id];
    if (!bonus?.bonus || hidden.has(promptKey(bonus))) return false;
    bonuses[q.id] = bonus;
    return true;
  });
  return { pool: paired, bonuses, starter: selection.starter };
}

export async function startSet(
  settings: Settings,
  profile: Profile,
  signal: AbortSignal,
  retry?: Question[],
  prepared?: Selection,
): Promise<Run> {
  const body = poolRequest(settings, profile.hidden);
  let selection = prepared;
  if (!retry && body && !selection) selection = await loadPool(body, signal);
  const { pool, starter, bonuses }: Selection = retry
    ? { pool: retry, starter: false }
    : selectPool(selection ?? { pool: [], starter: false }, settings, profile);
  const current = pool.length
    ? chooseNext(pool, settings, profile, [])
    : undefined;
  if (!current)
    throw new Error(
      settings.mode === "saved"
        ? "No saved questions match these filters. Bookmark questions as you practice."
        : settings.mode === "missed"
          ? "No misses to review with these filters."
          : settings.paired
            ? "No paired toss-ups match. Try another topic or choose regular toss-ups."
            : "No questions match these filters. Try another topic or format.",
    );
  return {
    id: uniqueId(),
    settings,
    pool,
    bonuses,
    current,
    index: 0,
    response: "",
    starter,
    limit: retry ? pool.length : Math.min(pool.length, settings.length),
    started: Date.now(),
  } satisfies Run;
}

export function turnKey(run: Run) {
  return `${run.id}-${run.index}${run.bonuses && run.current.bonus ? "-bonus" : ""}`;
}

export function earnedBonus(run: Run, result?: Attempt) {
  if (
    !run.bonuses ||
    run.current.bonus ||
    result?.outcome !== "correct" ||
    result.question.id !== run.current.id
  )
    return;
  return run.bonuses[run.current.id];
}

export function advance(run: Run, profile: Profile, round: Attempt[]): Run {
  const bonus = earnedBonus(
    run,
    round.find((a) => a.id === turnKey(run)),
  );
  const current =
    bonus ??
    (run.index + 1 < run.limit &&
      chooseNext(run.pool, run.settings, profile, round));
  if (!current) return { ...run, finished: true };
  return {
    ...run,
    current,
    response: "",
    index: bonus ? run.index : run.index + 1,
    started: Date.now(),
    buzz: undefined,
    buzzOffset: undefined,
    buzzWord: undefined,
    readingDone: undefined,
    repeatStarted: undefined,
    pause: undefined,
  };
}

export function resume(run: Run, now: number): Run {
  if (!run.pause) return run;
  const shift = now - run.pause;
  return {
    ...run,
    pause: undefined,
    started: run.started + shift,
    readingDone: run.readingDone ? run.readingDone + shift : undefined,
    repeatStarted:
      run.repeatStarted === undefined ? undefined : run.repeatStarted + shift,
    buzz: run.buzz ? run.buzz + shift : undefined,
  };
}

export function wordReadingEnd(run: Run) {
  return (
    run.started +
    readingLength(run.current) * (60000 / readingSpeed(run.settings))
  );
}

export function clockState(run: Run, now: number) {
  const { current, started, buzz, settings } = run;
  const clock = settings.clock;
  const mode = readingMode(settings);
  const wordMs = 60000 / readingSpeed(settings);
  const at = run.pause ?? now;
  const aloud = mode === "audio";
  const readEnd = aloud
    ? (run.readingDone ?? Infinity)
    : mode === "instant"
      ? started
      : wordReadingEnd(run);
  const needsBuzz = clock === "buzzer" && !current.bonus && !buzz;
  const listening =
    aloud &&
    !buzz &&
    (run.readingDone === undefined || run.repeatStarted !== undefined);
  const deadline =
    clock === "untimed" || listening
      ? Infinity
      : clock === "timed"
        ? readEnd + (current.bonus ? 30000 : 15000)
        : buzz
          ? buzz + 10000
          : readEnd + (current.bonus ? 20000 : 5000);
  const count = Math.max(1, Math.floor(((buzz ?? at) - started) / wordMs) + 1);
  return {
    deadline,
    remaining: deadline - at,
    needsBuzz,
    readEnd,
    aloud,
    listening,
    reading: listening || (mode === "words" && !buzz && at < readEnd),
    canRepeat:
      aloud &&
      current.bonus &&
      !listening &&
      !run.pause &&
      !run.finished &&
      at < deadline,
    visible: aloud
      ? readThrough(current, 0)
      : mode === "words"
        ? readThrough(current, run.buzzWord ?? count)
        : current,
  };
}

export function repeatBonus(run: Run, now: number): Run {
  if (!clockState(run, now).canRepeat) return run;
  return { ...run, repeatStarted: now };
}

export function finishReading(run: Run, now: number): Run {
  if (run.pause || !clockState(run, now).listening) return run;
  if (run.repeatStarted === undefined || run.readingDone === undefined)
    return { ...run, readingDone: now };
  // A repeat costs no answer time and grants no new answer time.
  const shift = Math.max(0, now - run.repeatStarted);
  return {
    ...run,
    repeatStarted: undefined,
    readingDone: run.readingDone + shift,
    started: run.started + shift,
  };
}
