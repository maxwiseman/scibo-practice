import type { Attempt } from "../progress";
import type { Competition, Round, View } from "./types";

// Use the same stable attempt IDs for live play and reconnects. Rulings
// can be revised until the host advances, so only consume committed rows.
export function personalAttempts(
  match: string,
  competition: Competition,
  history: View["history"],
  player: string,
) {
  const attempts: Attempt[] = [];
  for (const item of history) {
    const r = item.rulings.find((r) => r.id === player);
    if (!r || item.reason === "void") continue;
    const reading = r.reading ?? item.reading;
    attempts.push({
      id: `${match}-${item.index}-${Number(item.bonus)}-${player}`,
      session: match,
      mode: "multiplayer",
      question: item.question,
      competition,
      penalty: r.penalty,
      at: r.judgedAt,
      response: r.response,
      ms: r.elapsed,
      interrupt: r.early,
      ...(reading && { reading }),
      ...(r.point && { buzz: r.point }),
      outcome: r.correct ? "correct" : r.timeout ? "timeout" : "incorrect",
    });
  }
  return attempts;
}

// A toss-up with a successful rebound is already resolved. A lost bonus
// returns on its own, preserving the original right to answer when possible.
export function reviewRounds(history: View["history"]): Round[] {
  const rounds: Round[] = [];
  const seen = new Set<string>();
  for (const [i, row] of history.entries()) {
    if (
      row.reason === "void" ||
      row.rulings.some((r) => r.correct) ||
      seen.has(row.question.id)
    )
      continue;
    seen.add(row.question.id);
    const round: Round = { first: row.question };
    rounds.push(round);
    if (!row.bonus) continue;

    // Older timed-out bonuses can have no ruling. The winner of the
    // immediately preceding paired toss-up is still the rightful recipient.
    let recipient = row.rulings[0];
    const previous = history[i - 1];
    if (
      !recipient &&
      previous?.index === row.index &&
      !previous.bonus &&
      previous.reason !== "void"
    )
      recipient = previous.rulings.find((r) => r.correct);
    if (recipient?.team) round.retryTeam = recipient.team;
    else if (recipient) round.retryPlayer = recipient.id;
  }
  return rounds;
}
