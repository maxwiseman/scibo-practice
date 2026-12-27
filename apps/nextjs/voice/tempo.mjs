// Waveform similarity overlap-add (WSOLA). Keep the model's pronunciation
// and pitch at fast speeds by overlapping similar short windows of speech.
export function tempo(input, speed) {
  if (speed <= 1 || input.length < 1440) return input;
  const hop = 360; // 15 ms at 24 kHz
  const seek = 192;
  const out = new Float32Array(Math.round(input.length / speed));
  out.set(input.subarray(0, 2 * hop));
  for (let at = hop; at < out.length; at += hop) {
    const size = Math.min(hop * 2, out.length - at);
    const ideal = Math.min(Math.round(at * speed), input.length - size);
    // Keep the end of the sentence, including the last consonant.
    let best = input.length - size;
    let highest = -Infinity;
    if (size === 2 * hop) {
      // Compare a decimated overlap to find a close match in the next
      // window. Prefer the requested time when matching silence.
      for (let offset = -seek; offset <= seek; offset += 2) {
        const pos = ideal + offset;
        if (pos < 0 || pos + size > input.length) continue;
        let dot = 0,
          energy = 1e-8;
        for (let j = 0; j < hop; j += 3) {
          const a = out[at + j],
            b = input[pos + j];
          dot += a * b;
          energy += a * a + b * b;
        }
        const score = (2 * dot) / energy - 0.12 * (offset / seek) ** 2;
        if (score > highest) {
          highest = score;
          best = pos;
        }
      }
    }
    for (let j = 0; j < Math.min(hop, size); j++) {
      const t = j / hop;
      out[at + j] = out[at + j] * (1 - t) + input[best + j] * t;
    }
    if (size > hop) out.set(input.subarray(best + hop, best + size), at + hop);
  }
  return out;
}
