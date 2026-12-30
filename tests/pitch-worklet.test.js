import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKLET_PATH = path.resolve(
  __dirname,
  '../node_modules/@soundtouchjs/audio-worklet/.dist/soundtouch-processor.js',
);

function loadProcessorClass(sampleRate = 48000) {
  let registeredName = null;
  let ProcessorClass = null;
  const code = fs.readFileSync(WORKLET_PATH, 'utf8');

  class MockAudioWorkletProcessor {
    constructor() {
      this.port = { postMessage() {}, onmessage: null };
    }
  }

  const sandbox = {
    sampleRate,
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    registerProcessor(name, cls) {
      registeredName = name;
      ProcessorClass = cls;
    },
    console,
    Math,
    Float32Array,
    Int32Array,
    Uint32Array,
    Array,
    Number,
    Object,
    Map,
    Set,
    Error,
    TypeError,
    RangeError,
    isFinite,
    isNaN,
  };

  vm.runInNewContext(code, sandbox);
  return { registeredName, ProcessorClass };
}

test('soundtouch-processor registers with expected AudioParam descriptors', () => {
  const { registeredName, ProcessorClass } = loadProcessorClass(48000);
  assert.equal(registeredName, 'soundtouch-processor');
  assert.ok(ProcessorClass, 'Expected processor class to be registered');

  const paramNames = Array.from(ProcessorClass.parameterDescriptors, (d) => d.name);
  assert.deepEqual(paramNames, ['pitch', 'pitchSemitones', 'playbackRate']);
});

test('soundtouch-processor dynamically shifts a 440 Hz stereo sine wave accurately', () => {
  const sampleRate = 48000;
  const inputFreq = 440;
  const { ProcessorClass } = loadProcessorClass(sampleRate);
  const proc = new ProcessorClass({});

  let sampleIdx = 0;
  const semitoneSteps = [0, -2, -4, 3, 0];

  for (const semi of semitoneSteps) {
    const totalFrames = sampleRate; // 1 second per step
    const outAll = new Float32Array(totalFrames);

    for (let offset = 0; offset < totalFrames; offset += 128) {
      const inL = new Float32Array(128);
      const inR = new Float32Array(128);
      for (let i = 0; i < 128; i++) {
        const s = Math.sin((2 * Math.PI * inputFreq * sampleIdx) / sampleRate);
        sampleIdx++;
        inL[i] = s;
        inR[i] = s;
      }
      const outL = new Float32Array(128);
      const outR = new Float32Array(128);
      proc.process([[inL, inR]], [[outL, outR]], {
        pitch: new Float32Array([1]),
        pitchSemitones: new Float32Array([semi]),
        playbackRate: new Float32Array([1]),
      });
      outAll.set(outL, offset);
    }

    // Measure steady-state output in the second half of the block
    const start = Math.floor(totalFrames * 0.5);
    const end = totalFrames - 500;
    let sumSq = 0;
    let zeroCrossings = 0;
    for (let i = start; i < end; i++) {
      sumSq += outAll[i] * outAll[i];
      if (outAll[i - 1] <= 0 && outAll[i] > 0) {
        zeroCrossings++;
      }
    }

    const rms = Math.sqrt(sumSq / (end - start));
    const estFreq = (zeroCrossings * sampleRate) / (end - start);
    const expectedFreq = inputFreq * (2 ** (semi / 12));
    const relErr = Math.abs(estFreq - expectedFreq) / expectedFreq;

    assert.ok(rms > 0.5, `Expected non-silent RMS > 0.5 at ${semi} semitones, got ${rms.toFixed(3)}`);
    assert.ok(
      relErr <= 0.03,
      `Expected ~${expectedFreq.toFixed(1)} Hz at ${semi} semitones, got ${estFreq.toFixed(1)} Hz (${(relErr * 100).toFixed(2)}% error)`,
    );
  }
});

test('chrome-extension soundtouch-core shifts 440 Hz accurately in 2048-frame ScriptProcessor loop', () => {
  const corePath = path.resolve(__dirname, '../chrome-extension/soundtouch-core.js');
  const coreCode = fs.readFileSync(corePath, 'utf8');
  const sandbox = {
    console,
    Math,
    Float32Array,
    Int32Array,
    Uint32Array,
    Array,
    Number,
    Object,
    Map,
    Set,
    Error,
    TypeError,
    RangeError,
    isFinite,
    isNaN,
    globalThis: null,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(coreCode, sandbox);

  const SoundTouchCtor = sandbox.KaraokeSoundTouch;
  assert.equal(typeof SoundTouchCtor, 'function');

  const sampleRate = 48000;
  const inputFreq = 440;
  const bufferSize = 2048;
  const st = new SoundTouchCtor({ sampleRate });
  const inInterleaved = new Float32Array(bufferSize * 2);
  const outInterleaved = new Float32Array(bufferSize * 2);

  let sampleIdx = 0;
  for (const semi of [0, -2, -4, 3, 0]) {
    const blocks = Math.ceil(sampleRate / bufferSize);
    const totalFrames = blocks * bufferSize;
    const outAll = new Float32Array(totalFrames);

    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < bufferSize; i++) {
        const s = Math.sin((2 * Math.PI * inputFreq * sampleIdx) / sampleRate);
        sampleIdx++;
        inInterleaved[i * 2] = s;
        inInterleaved[i * 2 + 1] = s;
      }

      st.pitch = 2 ** (semi / 12);
      st.inputBuffer.putSamples(inInterleaved, 0, bufferSize);
      st.process();

      const available = st.outputBuffer.frameCount;
      const toExtract = Math.min(available, bufferSize);
      if (toExtract > 0) {
        st.outputBuffer.extract(outInterleaved, 0, toExtract);
        st.outputBuffer.receive(toExtract);
        for (let i = 0; i < toExtract; i++) {
          const l = outInterleaved[i * 2];
          outAll[b * bufferSize + i] = Number.isFinite(l) ? l : 0;
        }
      }
    }

    const start = Math.floor(totalFrames * 0.5);
    const end = totalFrames - 500;
    let sumSq = 0;
    let zeroCrossings = 0;
    for (let i = start; i < end; i++) {
      sumSq += outAll[i] * outAll[i];
      if (outAll[i - 1] <= 0 && outAll[i] > 0) {
        zeroCrossings++;
      }
    }

    const rms = Math.sqrt(sumSq / (end - start));
    const estFreq = (zeroCrossings * sampleRate) / (end - start);
    const expectedFreq = inputFreq * (2 ** (semi / 12));
    const relErr = Math.abs(estFreq - expectedFreq) / expectedFreq;

    assert.ok(rms > 0.5, `Expected core RMS > 0.5 at ${semi} semitones, got ${rms.toFixed(3)}`);
    assert.ok(
      relErr <= 0.03,
      `Expected core ~${expectedFreq.toFixed(1)} Hz at ${semi} semitones, got ${estFreq.toFixed(1)} Hz (${(relErr * 100).toFixed(2)}% error)`,
    );
  }
});
