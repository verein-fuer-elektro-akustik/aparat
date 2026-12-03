const MAX_CHANNELS = 32;
const START_TIMEOUT = 5000;

// The latency setting is only a request, a name or a number of ms; each
// browser picks its own buffer size for it.
const LATENCY_HINTS = { low: 'interactive', balanced: 'balanced', safe: 'playback' };

export class AudioEngine {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.ctx = null;
    this.node = null;
    this.channels = 0;
    this.inputChannels = 0; // known once the input is open
    this.mic = null;
    this.onDevice = () => {}; // the channel counts became known
    this.held = null; // the lock that is held while audio runs
  }

  get running() {
    return !!this.node;
  }

  send(message) {
    this.node?.port.postMessage(message);
  }

  // The browser can pause a running context by itself: the page went to the
  // background on a phone, another app took the sound card, the laptop slept.
  // Nothing here ever pauses it, so a context that is not running gets
  // started again.
  wake() {
    const state = this.ctx?.state;
    if (state === 'suspended' || state === 'interrupted') this.ctx.resume().catch(() => {});
  }

  // A page that holds a lock is not frozen or thrown out by the browser
  // while it sits in the background, even while the patch is silent (a synth
  // waiting for midi makes no sound). Shared, so every tab gets it.
  lock() {
    if (this.held || !navigator.locks) return;
    const held = { done: null };
    this.held = held;
    navigator.locks.request('aparat.audio', { mode: 'shared' }, () => new Promise((done) => {
      // audio may have stopped before the lock was given
      if (this.held === held) held.done = done;
      else done();
    })).catch(() => {});
  }

  async stop() {
    this.held?.done?.();
    this.held = null;
    this.closeInput();
    this.node = null;
    this.channels = 0;
    if (this.ctx) await this.ctx.close();
    this.ctx = null;
  }

  // sampleRate: a number, or 0 for the sound card's own rate (a different one
  // is converted by the browser); latency: low, balanced, safe or ms
  async start(sinkId, { sampleRate = 0, latency = 'low' } = {}) {
    await this.stop();
    const ms = Number(latency);
    const options = { latencyHint: ms > 0 ? ms / 1000 : LATENCY_HINTS[latency] ?? 'interactive' };
    if (sinkId) options.sinkId = sinkId;
    if (sampleRate) options.sampleRate = sampleRate;
    const ctx = new AudioContext(options);
    try {
      // relative to this file, not to the page, whose url changes with patches
      await ctx.audioWorklet.addModule(new URL('../engine/processor.js', import.meta.url));
      await Promise.race([
        ctx.resume(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('audio did not start')), START_TIMEOUT)),
      ]);
    } catch (err) {
      ctx.close().catch(() => {});
      throw err;
    }

    const dest = ctx.destination;
    const channels = Math.min(Math.max(dest.maxChannelCount, 1), MAX_CHANNELS);
    dest.channelCount = channels;
    dest.channelCountMode = 'explicit';
    dest.channelInterpretation = 'discrete';

    const node = new AudioWorkletNode(ctx, 'aparat', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [channels],
      channelCount: 8,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
    });
    node.port.onmessage = (e) => this.onMessage(e.data);
    node.connect(dest);

    this.ctx = ctx;
    this.node = node;
    this.channels = channels;
    ctx.addEventListener('statechange', () => this.wake());
    this.lock();
    this.onDevice();
  }

  // the delay from the engine to the speakers in ms, as far as the browser
  // knows it (outputLatency is 0 where it is not reported)
  get latencyMs() {
    if (!this.ctx) return 0;
    return Math.round(((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000);
  }

  closeInput() {
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
  }

  async openInput() {
    if (!this.ctx || this.mic) return;
    this.mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.inputChannels = this.mic.getAudioTracks()[0]?.getSettings().channelCount || 0;
    this.ctx.createMediaStreamSource(this.mic).connect(this.node);
    this.onDevice();
  }
}

// The sound card outputs. Browsers name them (and give their ids) only once
// the page may use a microphone, so it asks for one first; without one (none
// connected, say a usb interface that is unplugged now, or access refused)
// the outputs are still listed as far as the browser tells: a page that was
// allowed before gets them all. micError is why it did not get a microphone.
// ask: false lists without asking (when devices come and go).
export async function listOutputs({ ask = true } = {}) {
  let micError = null;
  try {
    if (ask) (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
  } catch (err) {
    micError = err;
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const outputs = devices.filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default');
  return { outputs, micError };
}
