#!/usr/bin/env node
/**
 * 情熱MAP 起動音プリセット WAV 生成スクリプト（外部パッケージ不要・標準 Node.js ESM のみ）
 *
 * 出力先: sounds/boot/*.wav
 * 共通仕様: 32,000 Hz / 16-bit signed PCM / ステレオ (2ch)
 *
 * 使い方:
 *   node scripts/generate-boot-sounds.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'sounds', 'boot');

const SAMPLE_RATE = 32000;
const CHANNELS = 2;
const BIT_DEPTH = 16;

// 再現性のある擬似乱数生成器（Mulberry32）
function createRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createStereoBuffer(durationSec) {
  const length = Math.round(durationSec * SAMPLE_RATE);
  return {
    length,
    left: new Float64Array(length),
    right: new Float64Array(length),
  };
}

// 定電力ステレオパン（pan: -1.0 = 左, 0.0 = 中央, +1.0 = 右）
function panGains(pan) {
  const clamped = Math.max(-1, Math.min(1, pan));
  const angle = (clamped + 1) * (Math.PI / 4);
  return {
    l: Math.cos(angle),
    r: Math.sin(angle),
  };
}

// 2-pole ローパスフィルタ（カットオフ周波数の時間変調に対応）
function createLowpass2Pole() {
  let y1 = 0;
  let y2 = 0;
  return function process(x, cutoffHz) {
    const fc = Math.max(40, Math.min(SAMPLE_RATE * 0.46, cutoffHz));
    const alpha = 1 - Math.exp((-2 * Math.PI * fc) / SAMPLE_RATE);
    y1 += alpha * (x - y1);
    y2 += alpha * (y1 - y2);
    return y2;
  };
}

// 1-pole ハイパスフィルタ（DC オフセット除去）
function removeDcOffset(buf, cutoffHz = 18) {
  const r = Math.exp((-2 * Math.PI * cutoffHz) / SAMPLE_RATE);
  for (const ch of [buf.left, buf.right]) {
    let prevX = 0;
    let prevY = 0;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      const y = x - prevX + r * prevY;
      prevX = x;
      prevY = y;
      ch[i] = y;
    }
  }
}

// ステレオ Freeverb / Schroeder リバーブ
function applyStereoReverb(buf, options = {}) {
  const {
    wet = 0.28,
    dry = 0.90,
    roomSize = 0.78,
    damp = 0.42,
    spreadMs = 0.7,
    preDelayMs = 14,
  } = options;

  const scale = SAMPLE_RATE / 44100;
  const stereoSpread = Math.round((spreadMs / 1000) * SAMPLE_RATE);
  const preDelaySamples = Math.max(0, Math.round((preDelayMs / 1000) * SAMPLE_RATE));

  // 8本の並列ダンピング付きコムフィルタ（左右でディレイ長をオフセット）
  const baseCombs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const baseAllpasses = [556, 441, 341, 225];

  function makeComb(delayLen) {
    return {
      buf: new Float64Array(delayLen),
      idx: 0,
      filterStore: 0,
      len: delayLen,
    };
  }

  function makeAllpass(delayLen) {
    return {
      buf: new Float64Array(delayLen),
      idx: 0,
      len: delayLen,
    };
  }

  const combsL = baseCombs.map((n) => makeComb(Math.max(16, Math.round(n * scale))));
  const combsR = baseCombs.map((n) => makeComb(Math.max(16, Math.round(n * scale) + stereoSpread)));
  const apsL = baseAllpasses.map((n) => makeAllpass(Math.max(8, Math.round(n * scale))));
  const apsR = baseAllpasses.map((n) => makeAllpass(Math.max(8, Math.round(n * scale) + Math.round(stereoSpread * 0.7))));

  const preBufL = new Float64Array(preDelaySamples + 1);
  const preBufR = new Float64Array(preDelaySamples + 1);
  let preIdx = 0;

  const damp2 = 1 - damp;
  const outL = new Float64Array(buf.length);
  const outR = new Float64Array(buf.length);

  for (let i = 0; i < buf.length; i++) {
    const inL = buf.left[i];
    const inR = buf.right[i];

    // プリディレイ
    const delayedL = preDelaySamples > 0 ? preBufL[preIdx] : inL;
    const delayedR = preDelaySamples > 0 ? preBufR[preIdx] : inR;
    if (preDelaySamples > 0) {
      preBufL[preIdx] = inL;
      preBufR[preIdx] = inR;
      preIdx = (preIdx + 1) % preDelaySamples;
    }

    // モノラル＋わずかなクロスフィード入力
    const revInL = (delayedL * 0.7 + delayedR * 0.3) * 0.14;
    const revInR = (delayedR * 0.7 + delayedL * 0.3) * 0.14;

    let accL = 0;
    let accR = 0;

    for (let c = 0; c < combsL.length; c++) {
      const cL = combsL[c];
      const yL = cL.buf[cL.idx];
      cL.filterStore = yL * damp2 + cL.filterStore * damp;
      cL.buf[cL.idx] = revInL + cL.filterStore * roomSize;
      cL.idx = (cL.idx + 1) % cL.len;
      accL += yL;

      const cR = combsR[c];
      const yR = cR.buf[cR.idx];
      cR.filterStore = yR * damp2 + cR.filterStore * damp;
      cR.buf[cR.idx] = revInR + cR.filterStore * roomSize;
      cR.idx = (cR.idx + 1) % cR.len;
      accR += yR;
    }

    // オールパスで密度を上げ、金属的な響きを消す
    for (let a = 0; a < apsL.length; a++) {
      const aL = apsL[a];
      const bL = aL.buf[aL.idx];
      const oL = -accL + bL;
      aL.buf[aL.idx] = accL + bL * 0.5;
      aL.idx = (aL.idx + 1) % aL.len;
      accL = oL;

      const aR = apsR[a];
      const bR = aR.buf[aR.idx];
      const oR = -accR + bR;
      aR.buf[aR.idx] = accR + bR * 0.5;
      aR.idx = (aR.idx + 1) % aR.len;
      accR = oR;
    }

    outL[i] = inL * dry + accL * wet;
    outR[i] = inR * dry + accR * wet;
  }

  buf.left = outL;
  buf.right = outR;
}

// 温かな1次・2次シェルビング的な胴鳴りブースト（Biquad Peaking EQ）
function applyPeakingEq(buf, freqHz, q, gainDb) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / SAMPLE_RATE;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * q);

  const b0 = 1 + alpha * A;
  const b1 = -2 * cosw0;
  const b2 = 1 - alpha * A;
  const a0 = 1 + alpha / A;
  const a1 = -2 * cosw0;
  const a2 = 1 - alpha / A;

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  for (const ch of [buf.left, buf.right]) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < ch.length; i++) {
      const x0 = ch[i];
      const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
      x2 = x1; x1 = x0;
      y2 = y1; y1 = y0;
      ch[i] = y0;
    }
  }
}

// マスタリング：DC除去、ソフトサチュレーション、ピーク -1.0 dBFS ノーマライズ、フェードイン/アウト
function masterBuffer(buf, options = {}) {
  const {
    fadeInMs = 5,
    fadeOutMs = 180,
    drive = 1.18,
    targetPeakDb = -1.0,
    tailFadeStartSec = null,
  } = options;

  removeDcOffset(buf, 18);

  const n = buf.length;
  const fadeInSamples = Math.max(1, Math.round((fadeInMs / 1000) * SAMPLE_RATE));
  const fadeOutSamples = Math.max(1, Math.round((fadeOutMs / 1000) * SAMPLE_RATE));
  const tailStart = tailFadeStartSec != null ? Math.round(tailFadeStartSec * SAMPLE_RATE) : n;

  // まず正規化して適度なサチュレーションを通す
  let prePeak = 0;
  for (let i = 0; i < n; i++) {
    const aL = Math.abs(buf.left[i]);
    const aR = Math.abs(buf.right[i]);
    if (aL > prePeak) prePeak = aL;
    if (aR > prePeak) prePeak = aR;
  }
  if (prePeak < 1e-8) prePeak = 1;

  const normTanh = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    buf.left[i] = Math.tanh((buf.left[i] / prePeak) * drive) / normTanh;
    buf.right[i] = Math.tanh((buf.right[i] / prePeak) * drive) / normTanh;
  }

  // スプラッシュ連動のテール減衰＋末尾スムーズフェードアウト
  for (let i = 0; i < n; i++) {
    let env = 1.0;
    if (i < fadeInSamples) {
      env *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeInSamples);
    }
    if (tailFadeStartSec != null && i >= tailStart) {
      const t = (i - tailStart) / Math.max(1, n - tailStart);
      env *= Math.pow(Math.max(0, 1 - t), 1.65);
    }
    if (i >= n - fadeOutSamples) {
      const rem = (n - 1 - i) / fadeOutSamples;
      env *= 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, rem));
    }
    buf.left[i] *= env;
    buf.right[i] *= env;
  }

  // ピーク -1.0 dBFS へノーマライズ
  let postPeak = 0;
  for (let i = 0; i < n; i++) {
    const aL = Math.abs(buf.left[i]);
    const aR = Math.abs(buf.right[i]);
    if (aL > postPeak) postPeak = aL;
    if (aR > postPeak) postPeak = aR;
  }
  const targetPeak = Math.pow(10, targetPeakDb / 20);
  const gain = postPeak > 1e-8 ? targetPeak / postPeak : 1;

  for (let i = 0; i < n; i++) {
    buf.left[i] *= gain;
    buf.right[i] *= gain;
  }
}

function encodeWavStereo16(buf) {
  const numSamples = buf.length;
  const bytesPerSample = BIT_DEPTH / 8;
  const blockAlign = CHANNELS * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;
  const out = Buffer.alloc(headerSize + dataSize);

  out.write('RIFF', 0);
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8);

  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16); // PCM fmt chunk size
  out.writeUInt16LE(1, 20); // PCM format
  out.writeUInt16LE(CHANNELS, 22);
  out.writeUInt32LE(SAMPLE_RATE, 24);
  out.writeUInt32LE(SAMPLE_RATE * blockAlign, 28);
  out.writeUInt16LE(blockAlign, 32);
  out.writeUInt16LE(BIT_DEPTH, 34);

  out.write('data', 36);
  out.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, buf.left[i]));
    const r = Math.max(-1, Math.min(1, buf.right[i]));
    out.writeInt16LE(Math.round(l * 32767), offset);
    out.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  return out;
}

function analyzeWav(wavBuf) {
  const sampleRate = wavBuf.readUInt32LE(24);
  const channels = wavBuf.readUInt16LE(22);
  const bitsPerSample = wavBuf.readUInt16LE(34);
  const dataSize = wavBuf.readUInt32LE(40);
  const frames = dataSize / (channels * (bitsPerSample / 8));

  let maxAbs = 0;
  let sumSq = 0;
  let clips = 0;
  const totalSamples = frames * channels;
  for (let i = 0; i < totalSamples; i++) {
    const s = wavBuf.readInt16LE(44 + i * 2);
    const norm = Math.abs(s) / 32768;
    if (norm > maxAbs) maxAbs = norm;
    if (s >= 32767 || s <= -32768) clips++;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples));
  const peakDb = 20 * Math.log10(Math.max(1e-9, maxAbs));
  const rmsDb = 20 * Math.log10(Math.max(1e-9, rms));
  return {
    durationSec: frames / sampleRate,
    sampleRate,
    channels,
    bitsPerSample,
    sizeKB: wavBuf.length / 1024,
    peakDb,
    rmsDb,
    clips,
  };
}

// =====================================================================
// プリセット 1: 朝のグランドピアノ (morning_piano.wav / 3.05s)
// D major 9th — 不調和度を持つ10倍音＋3本弦微細デチューン＋ハンマー打鍵ノイズ
// =====================================================================
function generateMorningPiano() {
  const duration = 3.05;
  const buf = createStereoBuffer(duration);
  const rng = createRng(202601);

  function addPianoNote(startSec, freq, velocity, decaySec, pan) {
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const { l, r } = panGains(pan);
    const B = 0.00022; // グランドピアノの弦の不調和度係数
    const numPartials = 10;
    const stringDetunes = [0, 0.00048, -0.00042]; // ±0.7〜0.8 cent の3本弦

    // 音域に応じた明るさ（低音はやや温かく、高音は澄んだ伸び）
    const pitchNorm = Math.max(0, Math.min(1, (Math.log2(freq / 130)) / 3.0));
    const maxLen = Math.min(buf.length - startIdx, Math.round((decaySec * 3.8 + 0.15) * SAMPLE_RATE));

    // ハンマー打鍵ノイズ用ローパス
    const hammerLp = createLowpass2Pole();
    const hammerCutoff = 900 + pitchNorm * 2200;

    // 各倍音の初期位相をわずかにランダム化
    const phases = [];
    for (let h = 1; h <= numPartials; h++) {
      phases.push([rng() * 0.08, rng() * 0.12, rng() * 0.12]);
    }

    for (let i = 0; i < maxLen; i++) {
      const t = i / SAMPLE_RATE;
      const attack = 1 - Math.exp(-t / 0.0038);
      let s = 0;

      for (let h = 1; h <= numPartials; h++) {
        const fhBase = h * freq * Math.sqrt(1 + B * h * h);
        if (fhBase > SAMPLE_RATE * 0.44) break;
        const amp = (1 / Math.pow(h, 1.28)) * (1 + (h === 2 ? 0.18 : 0) + (h === 3 ? 0.08 : 0));
        // 高倍音ほど速く減衰するピアノ特有の音色変化
        const hDecay = decaySec / (1 + (h - 1) * (0.42 + (1 - pitchNorm) * 0.18));
        const hEnv = Math.exp(-t / hDecay);
        if (hEnv < 0.0004) continue;

        let unison = 0;
        for (let st = 0; st < stringDetunes.length; st++) {
          const f = fhBase * (1 + stringDetunes[st]);
          unison += Math.sin(2 * Math.PI * f * t + phases[h - 1][st]);
        }
        s += (unison / 3) * amp * hEnv;
      }

      // 柔らかいフェルトハンマーの打鍵トランジェント（最初の約30ms）
      if (t < 0.035) {
        const rawNoise = rng() * 2 - 1;
        const filtered = hammerLp(rawNoise, hammerCutoff);
        const hEnv = Math.exp(-t / 0.0065) * (1 - Math.exp(-t / 0.0012));
        s += filtered * hEnv * 0.42;
      }

      const out = s * attack * velocity * 0.24;
      buf.left[startIdx + i] += out * l;
      buf.right[startIdx + i] += out * r;
    }
  }

  // Dmaj9: 低音ペダル D3 + A3 → 温かなアルペジオ
  const notes = [
    { t: 0.00, midi: 50, vel: 0.88, dec: 2.35, pan: -0.45 }, // D3
    { t: 0.07, midi: 57, vel: 0.72, dec: 2.15, pan: -0.25 }, // A3
    { t: 0.16, midi: 62, vel: 0.82, dec: 1.95, pan: -0.10 }, // D4
    { t: 0.27, midi: 66, vel: 0.86, dec: 1.85, pan:  0.08 }, // F#4
    { t: 0.39, midi: 69, vel: 0.82, dec: 1.75, pan:  0.22 }, // A4
    { t: 0.52, midi: 73, vel: 0.78, dec: 1.70, pan:  0.34 }, // C#5
    { t: 0.66, midi: 76, vel: 0.84, dec: 1.65, pan:  0.46 }, // E5
    { t: 0.82, midi: 78, vel: 0.90, dec: 1.85, pan:  0.28 }, // F#5 (頂点の余韻)
    // 1.15s に控えめな支えの低音 A3 を添えて温かみを持続
    { t: 1.05, midi: 62, vel: 0.46, dec: 1.60, pan: -0.18 }, // D4
  ];

  for (const n of notes) {
    addPianoNote(n.t, midiToFreq(n.midi), n.vel, n.dec, n.pan);
  }

  applyPeakingEq(buf, 280, 0.9, 2.2);
  applyStereoReverb(buf, { wet: 0.31, dry: 0.88, roomSize: 0.80, damp: 0.48, preDelayMs: 16 });
  masterBuffer(buf, { fadeInMs: 6, fadeOutMs: 220, drive: 1.15, tailFadeStartSec: 2.05 });
  return buf;
}

// =====================================================================
// プリセット 2: 陽だまりのマリンバ (warm_marimba.wav / 3.05s)
// G major 9th — 倍音比 1.0 / 3.98 / 9.2 ＋木管共鳴＋フェルトマレット
// =====================================================================
function generateWarmMarimba() {
  const duration = 3.05;
  const buf = createStereoBuffer(duration);
  const rng = createRng(202602);

  function addMarimbaNote(startSec, freq, velocity, pan, bodyDecay = 0.56) {
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const { l, r } = panGains(pan);
    const maxLen = Math.min(buf.length - startIdx, Math.round((bodyDecay * 4.5 + 0.1) * SAMPLE_RATE));
    const malletLp = createLowpass2Pole();

    for (let i = 0; i < maxLen; i++) {
      const t = i / SAMPLE_RATE;
      const attack = 1 - Math.exp(-t / 0.0022);

      // 基音：木管レゾネーターによる丸く温かな減衰
      const f1Env = Math.exp(-t / bodyDecay);
      const f1 = Math.sin(2 * Math.PI * freq * t);

      // 第2モード：マリンバ特有の約4倍音（3.98倍）、短く木質的に響く
      const f2Freq = freq * 3.98;
      const f2 = f2Freq < SAMPLE_RATE * 0.44
        ? Math.sin(2 * Math.PI * f2Freq * t) * 0.24 * Math.exp(-t / 0.095)
        : 0;

      // 第3モード：約9.2倍音（極短のアタック木の響き）
      const f3Freq = freq * 9.2;
      const f3 = f3Freq < SAMPLE_RATE * 0.44
        ? Math.sin(2 * Math.PI * f3Freq * t) * 0.08 * Math.exp(-t / 0.025)
        : 0;

      // フェルトマレット打撃（柔らかい帯域制限ノイズ）
      let hit = 0;
      if (t < 0.022) {
        hit = malletLp(rng() * 2 - 1, Math.min(2600, freq * 3.5)) * Math.exp(-t / 0.0045) * 0.22;
      }

      const out = (f1 * f1Env + f2 + f3 + hit) * attack * velocity * 0.34;
      buf.left[startIdx + i] += out * l;
      buf.right[startIdx + i] += out * r;
    }
  }

  // Gmaj9 の明るい上昇フレーズ＋温かな G3 支え
  const phrase = [
    { t: 0.00, midi: 55, vel: 0.72, pan: -0.30, dec: 1.05 }, // G3 (土台の共鳴)
    { t: 0.02, midi: 67, vel: 0.85, pan: -0.45, dec: 0.62 }, // G4
    { t: 0.16, midi: 71, vel: 0.88, pan: -0.22, dec: 0.60 }, // B4
    { t: 0.30, midi: 74, vel: 0.90, pan:  0.00, dec: 0.64 }, // D5
    { t: 0.45, midi: 78, vel: 0.84, pan:  0.22, dec: 0.65 }, // F#5
    { t: 0.61, midi: 81, vel: 0.82, pan:  0.42, dec: 0.72 }, // A5
    { t: 0.84, midi: 79, vel: 0.94, pan:  0.08, dec: 1.15 }, // G5 (着地)
    { t: 0.84, midi: 62, vel: 0.56, pan: -0.18, dec: 1.25 }, // D4 (和音の支え)
    { t: 0.86, midi: 71, vel: 0.52, pan:  0.28, dec: 1.20 }, // B4 (3度の温かみ)
    // 軽やかな木管の余韻
    { t: 1.16, midi: 67, vel: 0.36, pan: -0.10, dec: 0.95 }, // G4
    { t: 1.19, midi: 74, vel: 0.34, pan:  0.22, dec: 0.95 }, // D5
  ];

  for (const n of phrase) {
    addMarimbaNote(n.t, midiToFreq(n.midi), n.vel, n.pan, n.dec);
  }

  applyPeakingEq(buf, 340, 0.85, 2.5);
  applyStereoReverb(buf, { wet: 0.22, dry: 0.92, roomSize: 0.68, damp: 0.55, preDelayMs: 11 });
  masterBuffer(buf, { fadeInMs: 5, fadeOutMs: 220, drive: 1.14, tailFadeStartSec: 2.05 });
  return buf;
}

// =====================================================================
// プリセット 3: 夜明けのシネマティック (sunrise_pad.wav / 3.05s)
// E major add9 — 暗闇から光が広がる LPF スイープパッド＋澄んだスパークルベル
// =====================================================================
function generateSunrisePad() {
  const duration = 3.05;
  const buf = createStereoBuffer(duration);
  const rng = createRng(202603);

  // ウォーム・スーパーパッド（デチューンされた正弦＋三角波ハイブリッド）
  const padVoices = [
    { midi: 52, amp: 0.28, pan:  0.00 }, // E3
    { midi: 59, amp: 0.22, pan: -0.35 }, // B3
    { midi: 64, amp: 0.24, pan:  0.35 }, // E4
    { midi: 68, amp: 0.20, pan: -0.22 }, // G#4
    { midi: 66, amp: 0.14, pan:  0.22 }, // F#4 (add9 の夜明け感)
  ];

  const detuneCents = [-10, -4, 0, 4, 10];
  const lpfL = createLowpass2Pole();
  const lpfR = createLowpass2Pole();

  // 各ボイスの初期位相
  const voiceState = padVoices.map((v) => ({
    ...v,
    baseFreq: midiToFreq(v.midi),
    phases: detuneCents.map(() => rng() * Math.PI * 2),
    gains: panGains(v.pan),
  }));

  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    // 暗闇から光が差すようなエンベロープ
    const swell = 1 - Math.exp(-Math.pow(t / 0.58, 1.8));
    const tail = t < 1.85 ? 1.0 : Math.exp(-(t - 1.85) / 0.62);
    const padEnv = swell * tail;

    // 時間変調ローパスカットオフ（240Hz → 2600Hz へ開く → 後半わずかに落ち着く）
    const openCurve = t < 1.45
      ? Math.pow(Math.min(1, t / 1.45), 1.35)
      : Math.max(0.45, 1.0 - (t - 1.45) * 0.32);
    const cutoff = 240 + openCurve * 2400;

    let mixL = 0;
    let mixR = 0;
    for (const v of voiceState) {
      let s = 0;
      for (let d = 0; d < detuneCents.length; d++) {
        const freq = v.baseFreq * Math.pow(2, detuneCents[d] / 1200);
        const ph = v.phases[d] + (2 * Math.PI * freq) / SAMPLE_RATE;
        v.phases[d] = ph > Math.PI * 2 ? ph - Math.PI * 2 : ph;
        // 柔らかい正弦波＋2次倍音を薄く混ぜて豊かなアナログ感に
        s += Math.sin(ph) * 0.78 + Math.sin(ph * 2) * 0.16 + Math.sin(ph * 3) * 0.06;
      }
      const val = (s / detuneCents.length) * v.amp;
      mixL += val * v.gains.l;
      mixR += val * v.gains.r;
    }

    // ステレオ感をわずかに強調するカットオフ差
    buf.left[i] = lpfL(mixL, cutoff) * padEnv * 0.66;
    buf.right[i] = lpfR(mixR, cutoff * 1.04) * padEnv * 0.66;
  }

  // 0.55s 以降に光が差し込むスパークルベル（B4, E5, F#5, B5）
  function addSparkleBell(startSec, freq, velocity, pan, decaySec) {
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const { l, r } = panGains(pan);
    const maxLen = Math.min(buf.length - startIdx, Math.round((decaySec * 3.5) * SAMPLE_RATE));
    for (let i = 0; i < maxLen; i++) {
      const t = i / SAMPLE_RATE;
      const attack = 1 - Math.exp(-t / 0.012);
      const env = Math.exp(-t / decaySec);
      const s =
        Math.sin(2 * Math.PI * freq * t) * 0.68 +
        Math.sin(2 * Math.PI * (freq * 2) * t) * 0.22 * Math.exp(-t / (decaySec * 0.65)) +
        Math.sin(2 * Math.PI * (freq * 3) * t) * 0.10 * Math.exp(-t / (decaySec * 0.35));
      const out = s * attack * env * velocity * 0.18;
      buf.left[startIdx + i] += out * l;
      buf.right[startIdx + i] += out * r;
    }
  }

  addSparkleBell(0.55, midiToFreq(71), 0.72, -0.32, 1.35); // B4
  addSparkleBell(0.82, midiToFreq(76), 0.85,  0.28, 1.45); // E5
  addSparkleBell(1.08, midiToFreq(78), 0.74, -0.18, 1.35); // F#5
  addSparkleBell(1.36, midiToFreq(83), 0.64,  0.38, 1.25); // B5

  applyPeakingEq(buf, 260, 0.8, 1.8);
  applyStereoReverb(buf, { wet: 0.38, dry: 0.82, roomSize: 0.86, damp: 0.38, preDelayMs: 22, spreadMs: 1.0 });
  masterBuffer(buf, { fadeInMs: 14, fadeOutMs: 260, drive: 1.12, tailFadeStartSec: 2.05 });
  return buf;
}

// =====================================================================
// プリセット 4: アコースティック・ハープ (acoustic_harp.wav / 3.05s)
// C major 7th — Karplus-Strong 物理モデリング撥弦＋線形補間分数ディレイ
// =====================================================================
function generateAcousticHarp() {
  const duration = 3.05;
  const buf = createStereoBuffer(duration);
  const rng = createRng(202604);

  function addPluckedString(startSec, freq, velocity, pan, damping = 0.9962, brightness = 0.42) {
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const { l, r } = panGains(pan);
    const maxLen = buf.length - startIdx;
    if (maxLen <= 0) return;

    // 1次ローパス遅延による約0.5サンプル位相遅れを補正して音程を正確に合わせる
    const delayExact = SAMPLE_RATE / freq - 0.5;
    const bufLen = Math.max(4, Math.ceil(delayExact) + 2);
    const ring = new Float64Array(bufLen);
    const intDelay = Math.floor(delayExact);
    const frac = delayExact - intDelay;

    // 励起ノイズをローパスで丸めて「指で爪弾く柔らかさ」を表現
    const excLp = createLowpass2Pole();
    const excCutoff = Math.max(700, Math.min(4800, freq * (3.2 + brightness * 4.5)));
    let prevExc = 0;
    for (let i = 0; i < bufLen; i++) {
      const n = (rng() * 2 - 1);
      const shaped = excLp(n, excCutoff);
      ring[i] = shaped * 0.72 + prevExc * 0.28;
      prevExc = shaped;
    }

    // DC 成分を軽く除去して立ち上がりをクリーンに
    let mean = 0;
    for (let i = 0; i < bufLen; i++) mean += ring[i];
    mean /= bufLen;
    for (let i = 0; i < bufLen; i++) ring[i] -= mean;

    let writeIdx = 0;
    let prevSample = 0;

    for (let i = 0; i < maxLen; i++) {
      // 線形補間分数ディレイの読み出し
      let rIdx0 = writeIdx - intDelay;
      if (rIdx0 < 0) rIdx0 += bufLen;
      let rIdx1 = rIdx0 - 1;
      if (rIdx1 < 0) rIdx1 += bufLen;

      const delayed = ring[rIdx0] * (1 - frac) + ring[rIdx1] * frac;
      // Karplus-Strong 減衰ローパスループ
      const filtered = damping * (0.52 * delayed + 0.48 * prevSample);
      prevSample = delayed;

      ring[writeIdx] = filtered;
      writeIdx = (writeIdx + 1) % bufLen;

      const attack = i < 48 ? i / 48 : 1.0;
      const out = delayed * attack * velocity * 0.34;
      buf.left[startIdx + i] += out * l;
      buf.right[startIdx + i] += out * r;
    }
  }

  // Cmaj7: C3 支え → C4, E4, G4, B4, D5, G5 の優美な爪弾きアルペジオ
  const strings = [
    { t: 0.00, midi: 48, vel: 0.85, pan: -0.40, damp: 0.9978, bright: 0.30 }, // C3
    { t: 0.08, midi: 55, vel: 0.65, pan: -0.25, damp: 0.9974, bright: 0.34 }, // G3
    { t: 0.16, midi: 60, vel: 0.78, pan: -0.14, damp: 0.9970, bright: 0.42 }, // C4
    { t: 0.27, midi: 64, vel: 0.82, pan:  0.00, damp: 0.9968, bright: 0.45 }, // E4
    { t: 0.38, midi: 67, vel: 0.80, pan:  0.14, damp: 0.9967, bright: 0.48 }, // G4
    { t: 0.50, midi: 71, vel: 0.84, pan:  0.26, damp: 0.9965, bright: 0.50 }, // B4
    { t: 0.63, midi: 74, vel: 0.78, pan:  0.38, damp: 0.9963, bright: 0.52 }, // D5
    { t: 0.78, midi: 79, vel: 0.88, pan:  0.22, damp: 0.9964, bright: 0.55 }, // G5
  ];

  for (const s of strings) {
    addPluckedString(s.t, midiToFreq(s.midi), s.vel, s.pan, s.damp, s.bright);
  }

  // アコースティック胴鳴りブースト（240Hz 付近の温かさ）
  applyPeakingEq(buf, 240, 0.85, 3.0);
  applyPeakingEq(buf, 420, 1.0, 1.4);
  applyStereoReverb(buf, { wet: 0.32, dry: 0.88, roomSize: 0.79, damp: 0.45, preDelayMs: 14 });
  masterBuffer(buf, { fadeInMs: 5, fadeOutMs: 220, drive: 1.16, tailFadeStartSec: 2.05 });
  return buf;
}

// =====================================================================
// プリセット 5: クリスタル・グロッケン (crystal_bell.wav / 3.05s)
// F major 9th — 耳に刺さらない透明感のある鉄琴／チェレスタ＋柔らかな支えパッド
// =====================================================================
function generateCrystalBell() {
  const duration = 3.05;
  const buf = createStereoBuffer(duration);

  // 柔らかな F3 + C4 パッドの支え
  const padFreqs = [
    { freq: midiToFreq(53), amp: 0.14, pan: -0.25 }, // F3
    { freq: midiToFreq(60), amp: 0.12, pan:  0.25 }, // C4
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.25)) * Math.exp(-t / 1.85);
    for (const p of padFreqs) {
      const { l, r } = panGains(p.pan);
      const val = Math.sin(2 * Math.PI * p.freq * t) * p.amp * env;
      buf.left[i] += val * l;
      buf.right[i] += val * r;
    }
  }

  // チェレスタ／鉄琴の透明な倍音（1.0 / 2.756 / 5.404 を繊細なバランスで）
  function addBellNote(startSec, freq, velocity, pan, decaySec) {
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const { l, r } = panGains(pan);
    const maxLen = Math.min(buf.length - startIdx, Math.round((decaySec * 3.8 + 0.1) * SAMPLE_RATE));

    for (let i = 0; i < maxLen; i++) {
      const t = i / SAMPLE_RATE;
      const attack = 1 - Math.exp(-t / 0.0045);

      const f1 = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / decaySec);
      // わずかなユニゾン揺らぎで水晶の輝きを演出
      const f1b = Math.sin(2 * Math.PI * (freq * 1.0014) * t) * 0.28 * Math.exp(-t / (decaySec * 0.92));

      const f2Freq = freq * 2.756;
      const f2 = f2Freq < 5400
        ? Math.sin(2 * Math.PI * f2Freq * t) * 0.18 * Math.exp(-t / (decaySec * 0.34))
        : 0;

      const f3Freq = freq * 5.404;
      const f3 = f3Freq < 5600
        ? Math.sin(2 * Math.PI * f3Freq * t) * 0.06 * Math.exp(-t / 0.11)
        : 0;

      const out = (f1 + f1b + f2 + f3) * attack * velocity * 0.24;
      buf.left[startIdx + i] += out * l;
      buf.right[startIdx + i] += out * r;
    }
  }

  // Fmaj9 の澄んだ上昇フレーズ（気づきやすさを残しつつ耳障りな超高音を除去）
  const notes = [
    { t: 0.00, midi: 65, vel: 0.80, pan: -0.36, dec: 1.45 }, // F4
    { t: 0.14, midi: 69, vel: 0.82, pan: -0.18, dec: 1.40 }, // A4
    { t: 0.28, midi: 72, vel: 0.86, pan:  0.02, dec: 1.45 }, // C5
    { t: 0.48, midi: 79, vel: 0.84, pan:  0.24, dec: 1.50 }, // G5
    { t: 0.72, midi: 84, vel: 0.90, pan:  0.10, dec: 1.75 }, // C6
    { t: 0.74, midi: 77, vel: 0.52, pan: -0.20, dec: 1.65 }, // F5 (柔らかな重なり)
  ];

  for (const n of notes) {
    addBellNote(n.t, midiToFreq(n.midi), n.vel, n.pan, n.dec);
  }

  // 5.5kHz 2-pole LPF で耳への刺さりを完全に除去
  const lpL = createLowpass2Pole();
  const lpR = createLowpass2Pole();
  for (let i = 0; i < buf.length; i++) {
    buf.left[i] = lpL(buf.left[i], 5500);
    buf.right[i] = lpR(buf.right[i], 5500);
  }

  applyStereoReverb(buf, { wet: 0.36, dry: 0.84, roomSize: 0.83, damp: 0.42, preDelayMs: 18 });
  masterBuffer(buf, { fadeInMs: 6, fadeOutMs: 240, drive: 1.12, tailFadeStartSec: 2.05 });
  return buf;
}

// =====================================================================
// プリセット 6: 静かな朝の和音 (calm_earth.wav / 2.45s)
// A major add9 — Rhodes エレピ風・緩やかなステレオパン揺らぎ（トレモロ）
// =====================================================================
function generateCalmEarth() {
  const duration = 2.45;
  const buf = createStereoBuffer(duration);

  function addRhodesNote(startSec, freq, velocity, decaySec, basePan, tremPhaseOffset) {
    const startIdx = Math.round(startSec * SAMPLE_RATE);
    const maxLen = Math.min(buf.length - startIdx, Math.round((decaySec * 3.8 + 0.1) * SAMPLE_RATE));

    for (let i = 0; i < maxLen; i++) {
      const t = i / SAMPLE_RATE;
      const attack = 1 - Math.exp(-t / 0.0085);

      // 基音：丸く温かい正弦波
      const body = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / decaySec);
      // 2次倍音：わずかな温もり
      const h2 = Math.sin(2 * Math.PI * (freq * 2) * t) * 0.14 * Math.exp(-t / (decaySec * 0.55));
      // タイン（金属舌）の柔らかいアタック倍音
      const tineFreq = freq * 7.0;
      const tine = tineFreq < 4600
        ? Math.sin(2 * Math.PI * tineFreq * t) * 0.075 * Math.exp(-t / 0.065)
        : 0;
      // ほんのりとしたベル成分（3倍音）
      const h3 = freq * 3 < 4800
        ? Math.sin(2 * Math.PI * (freq * 3) * t) * 0.06 * Math.exp(-t / 0.18)
        : 0;

      // Rhodes 特有の緩やかなステレオトレモロ（約3.2Hz）
      const pan = basePan + Math.sin(2 * Math.PI * 3.2 * t + tremPhaseOffset) * 0.18;
      const { l, r } = panGains(pan);

      const out = (body + h2 + h3 + tine) * attack * velocity * 0.25;
      buf.left[startIdx + i] += out * l;
      buf.right[startIdx + i] += out * r;
    }
  }

  // A add9: A3 + E4 の温かいベース着地 → 0.22s に B4 + C#5 + E5 の柔らかな和音
  const chord = [
    { t: 0.00, midi: 57, vel: 0.84, dec: 1.65, pan: -0.18, ph: 0.0 }, // A3
    { t: 0.04, midi: 64, vel: 0.72, dec: 1.55, pan:  0.18, ph: 1.2 }, // E4
    { t: 0.22, midi: 71, vel: 0.68, dec: 1.40, pan: -0.26, ph: 0.4 }, // B4
    { t: 0.24, midi: 73, vel: 0.76, dec: 1.45, pan:  0.04, ph: 1.6 }, // C#5
    { t: 0.26, midi: 76, vel: 0.70, dec: 1.45, pan:  0.28, ph: 2.8 }, // E5
  ];

  for (const n of chord) {
    addRhodesNote(n.t, midiToFreq(n.midi), n.vel, n.dec, n.pan, n.ph);
  }

  const lpL = createLowpass2Pole();
  const lpR = createLowpass2Pole();
  for (let i = 0; i < buf.length; i++) {
    buf.left[i] = lpL(buf.left[i], 3800);
    buf.right[i] = lpR(buf.right[i], 3800);
  }

  applyPeakingEq(buf, 300, 0.8, 2.0);
  applyStereoReverb(buf, { wet: 0.24, dry: 0.90, roomSize: 0.70, damp: 0.56, preDelayMs: 12 });
  masterBuffer(buf, { fadeInMs: 8, fadeOutMs: 220, drive: 1.15, tailFadeStartSec: 1.65 });
  return buf;
}

const PRESETS = [
  { file: 'morning_piano.wav', name: '朝のグランドピアノ', generate: generateMorningPiano },
  { file: 'warm_marimba.wav', name: '陽だまりのマリンバ', generate: generateWarmMarimba },
  { file: 'sunrise_pad.wav', name: '夜明けのシネマティック', generate: generateSunrisePad },
  { file: 'acoustic_harp.wav', name: 'アコースティック・ハープ', generate: generateAcousticHarp },
  { file: 'crystal_bell.wav', name: 'クリスタル・グロッケン', generate: generateCrystalBell },
  { file: 'calm_earth.wav', name: '静かな朝の和音', generate: generateCalmEarth },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

console.log(`Generating ${PRESETS.length} boot sound WAV presets to ${OUT_DIR}...`);
let allOk = true;

for (const preset of PRESETS) {
  const buf = preset.generate();
  const wav = encodeWavStereo16(buf);
  const outPath = path.join(OUT_DIR, preset.file);
  fs.writeFileSync(outPath, wav);

  const info = analyzeWav(wav);
  const peakOk = info.peakDb >= -2.5 && info.peakDb <= -0.5;
  const rmsOk = info.rmsDb >= -24.0 && info.rmsDb <= -10.0;
  const clipOk = info.clips === 0;
  const ok = peakOk && rmsOk && clipOk;
  if (!ok) allOk = false;

  console.log(
    `  ${ok ? 'OK  ' : 'WARN'} ${preset.file.padEnd(20)} ` +
    `${info.durationSec.toFixed(2)}s  ${info.sampleRate}Hz ${info.channels}ch ${info.bitsPerSample}bit  ` +
    `${info.sizeKB.toFixed(1)}KB  peak=${info.peakDb.toFixed(2)}dB  rms=${info.rmsDb.toFixed(2)}dB  clips=${info.clips}`
  );
}

if (!allOk) {
  console.error('Some generated WAV files fell outside target loudness/clipping thresholds.');
  process.exit(1);
}
console.log('All boot sound presets generated successfully.');
