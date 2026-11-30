const SAMPLE_COUNT = 30;

const samples = new Float64Array(SAMPLE_COUNT);
let sampleIndex = 0;
let sampleTotal = 0;

export function recordFrameTime(ms) {
  sampleIndex = (sampleIndex + 1) % SAMPLE_COUNT;
  samples[sampleIndex] = ms;
  sampleTotal = Math.min(SAMPLE_COUNT, sampleTotal + 1);
}

export function getAverageFrameTime() {
  if (sampleTotal === 0) return null;
  let sum = 0;
  for (let i = 0; i < sampleTotal; i++) sum += samples[(sampleIndex - i + SAMPLE_COUNT) % SAMPLE_COUNT];
  return sum / sampleTotal;
}
