// MIDI output: sends what the pads play (the same messages Midy gets) to a MIDI output port
// or, over WebMidiLink, to a practice app in another window,
// so that other apps (for example pianoroll-trainer, in its "MIDI keyboard" input) can use it as a MIDI keyboard.
// This file only builds the MIDI messages and hands them to `send`; it does not use the Web MIDI API
// (see index.js for the port), so it can be tested without a browser (tests/midi-output_test.js).
//
// The channels are the same as the ones of Midy's MPE zones:
//   hand 0: master 0, members 1-7   hand 1: master 15, members 8-14
// Two things are changed on the way out, because channel 10 (index 9) is the drum channel for most receivers
// (pianoroll-trainer ignores it too):
//   - The upper zone has channel 9 as a member channel. A note on it is sent on a free member channel instead
//     (only while the note is held, see `outChannel`).
//   - A hand in drum mode sends its notes on channel 9, and nothing else (no bank, program, bend or pressure).

const DRUM_CHANNEL = 9;
const MEMBER_CHANNELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
// Candidates for channel 9's notes: the ones Midy hands out last come first, so they are the least likely to collide
const REPLACEMENT_CANDIDATES = [14, 13, 12, 11, 10, 8, 7, 6, 5, 4, 3, 2, 1];
const MPE_MEMBER_COUNT = 7;
const PITCH_BEND_RANGE_SEMITONES = 12; // Midy: setPitchBendRange(1200)

function handOf(channel) {
  return channel < 8 ? 0 : 1;
}

export class MidiOutput {
  #send = null;
  #active = [];
  #drum = [false, false];
  #replacement = -1; // output channel that stands for channel 9 now (-1: not chosen)

  constructor() {
    for (let i = 0; i < 16; i++) this.#active.push(new Set());
  }

  get connected() {
    return this.#send !== null;
  }

  /**
   * Start sending. Sets the MPE zones and the pitch bend range of the receiver to what Midy uses.
   * @param {(bytes: number[]) => void} send
   */
  attach(send) {
    this.detach();
    this.#send = send;
    this.#configure();
  }

  /** Stop sending. Releases all the notes first. */
  detach() {
    if (this.#send === null) return;
    this.allNotesOff();
    this.#send = null;
  }

  /** The drum toggle of a hand (see initDrumToggle in index.js). */
  setDrum(hand, enabled) {
    this.#drum[hand] = enabled;
  }

  noteOn(channel, note, velocity) {
    if (this.#send === null) return;
    const out = this.#outChannel(channel);
    this.#active[channel].add(note);
    this.#send([0x90 | out, note, Math.max(1, velocity)]); // velocity 0 would be a note off
  }

  noteOff(channel, note) {
    if (this.#send === null) return;
    const out = this.#outChannel(channel);
    this.#active[channel].delete(note);
    this.#send([0x80 | out, note, 64]);
  }

  pitchBend(channel, value) {
    if (this.#send === null || this.#drum[handOf(channel)]) return;
    const out = this.#outChannel(channel);
    this.#send([0xe0 | out, value & 0x7f, (value >> 7) & 0x7f]);
  }

  channelPressure(channel, value) {
    if (this.#send === null || this.#drum[handOf(channel)]) return;
    this.#send([0xd0 | this.#outChannel(channel), value]);
  }

  controlChange(channel, controller, value) {
    if (this.#send === null || this.#drum[handOf(channel)]) return;
    this.#send([0xb0 | this.#outChannel(channel), controller, value]);
  }

  programChange(channel, program) {
    if (this.#send === null || this.#drum[handOf(channel)]) return;
    this.#send([0xc0 | this.#outChannel(channel), program]);
  }

  /** The finger is up: the channel goes back to Midy's pool (see releaseMPEChannel). */
  releaseChannel(channel) {
    this.#active[channel].clear();
    if (channel === DRUM_CHANNEL) this.#replacement = -1;
  }

  allNotesOff() {
    if (this.#send === null) return;
    for (let channel = 0; channel < 16; channel++) {
      this.#send([0xb0 | channel, 123, 0]); // all notes off
      this.#active[channel].clear();
    }
    this.#replacement = -1;
  }

  // The channel a message goes out on
  #outChannel(channel) {
    if (this.#drum[handOf(channel)]) return DRUM_CHANNEL;
    if (channel !== DRUM_CHANNEL) return channel;
    if (this.#replacement < 0) {
      for (let i = 0; i < REPLACEMENT_CANDIDATES.length; i++) {
        if (this.#active[REPLACEMENT_CANDIDATES[i]].size === 0) {
          this.#replacement = REPLACEMENT_CANDIDATES[i];
          break;
        }
      }
      if (this.#replacement < 0) this.#replacement = REPLACEMENT_CANDIDATES[0]; // every channel is busy
    }
    return this.#replacement;
  }

  #configure() {
    // MPE zones (RPN 6: the number of member channels), on the master channels
    for (const master of [0, 15]) {
      this.#send([0xb0 | master, 101, 0]);
      this.#send([0xb0 | master, 100, 6]);
      this.#send([0xb0 | master, 6, MPE_MEMBER_COUNT]);
      this.#send([0xb0 | master, 101, 127]); // RPN null
      this.#send([0xb0 | master, 100, 127]);
    }
    // Pitch bend range of the member channels (RPN 0), the same as Midy
    for (let i = 0; i < MEMBER_CHANNELS.length; i++) {
      const channel = MEMBER_CHANNELS[i];
      if (channel === DRUM_CHANNEL) continue; // its notes are sent on another channel
      this.#send([0xb0 | channel, 101, 0]);
      this.#send([0xb0 | channel, 100, 0]);
      this.#send([0xb0 | channel, 6, PITCH_BEND_RANGE_SEMITONES]);
      this.#send([0xb0 | channel, 38, 0]);
      this.#send([0xb0 | channel, 101, 127]);
      this.#send([0xb0 | channel, 100, 127]);
    }
  }
}

/**
 * The WebMidiLink form of one MIDI message
 * (https://www.g200kg.com/en/docs/webmidilink/spec.html):
 * comma-separated hex bytes after "midi", e.g. "midi,90,3c,7f".
 * @param {number[]} bytes
 * @returns {string}
 */
export function webMidiLinkMessage(bytes) {
  return "midi," + bytes.map((byte) => byte.toString(16)).join(",");
}

// The same WebMidiLink messages also travel over this BroadcastChannel, so
// that a practice app opened separately (not from here) can receive them.
// BroadcastChannel only reaches the same origin in the same browser.
export const WEB_MIDI_LINK_CHANNEL = "marmooo-webmidilink";
