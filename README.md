# Hexatone

A hexagonal MPE MIDI controller with Wicki-Hayden layout powered by
[Midy](https://github.com/marmooo/midy).

## Build

```
bash build.sh
```

## MIDI output (practice apps)

What you play can be sent to another app, so that it can use this app as a MIDI
keyboard. Typical use: practice with one of the score practice apps:

- [Pianoroll Trainer](https://marmooo.github.io/pianoroll-trainer/) — falling
  notes on a piano roll
- [alphaTab Trainer](https://marmooo.github.io/alphatab-trainer/) — sheet music
  rendered by alphaTab
- [OSMD Trainer](https://marmooo.github.io/osmd-trainer/) — sheet music rendered
  by OpenSheetMusicDisplay
- [Verovio Trainer](https://marmooo.github.io/verovio-trainer/) — sheet music
  rendered by Verovio

There are two connections, chosen under the **MIDI output** switch:

- **WebMidiLink** (default):
  [WebMidiLink](https://www.g200kg.com/en/docs/webmidilink/spec.html) messages
  (`midi,90,3c,7f`). No virtual MIDI port and no Web MIDI permission are needed,
  so Safari works too. A practice app opened from the buttons under the switch
  (the "open in" radio chooses a popup or a tab; the links carry `rel="opener"`,
  without which `target="_blank"` would drop `window.opener`), or one that
  opened this app, receives them over `window.postMessage`. A separately opened
  tab of the same origin receives them over BroadcastChannel
  (`marmooo-webmidilink`) instead; the notes go one way or the other, never
  both, so they are not delivered twice. Turn on **MIDI output** here and choose
  **WebMidiLink** in the practice app; the order does not matter. Presence is
  MIDI Active Sensing (`midi,fe`) sent both ways every 150ms (half the 300ms
  Active Sensing period; arriving within 2 seconds counts as connected, allowing
  for hidden-tab timer throttling), and the practice app sends `link,ready` once
  when it starts listening. While a related practice window is listening,
  nothing is broadcast, so a separately opened tab does not show "connected"
  while the notes go to the related window.
- **Web MIDI**: a MIDI output port, as below.

For Web MIDI:

1. Prepare a MIDI port that another app on the same device can read: a virtual
   MIDI port, or a USB / Bluetooth MIDI device.
   - Windows: [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html)
   - macOS: IAC Driver (Audio MIDI Setup > MIDI Studio > IAC Driver > "Device is
     online")
   - Linux: the ALSA "Midi Through" port, which most distributions have already.
     If it is not listed, run `sudo modprobe snd-seq-dummy`. Browsers use the
     ALSA sequencer for Web MIDI, so "Midi Through Port-0" is listed as both an
     input and an output: choose it as the output here and as the MIDI keyboard
     input in the practice app. (Not tested with this repository.)
2. In this app, open the settings, turn on **MIDI output**, choose **Web MIDI**,
   and choose the port. "Also play the sound on this device" turns the sound of
   this app itself on and off.
3. Open a score practice app from the buttons under the MIDI output switch (the
   four apps above; each opens in another window, with its favicon), and choose
   **Web MIDI** in its game settings.

- The messages are the ones Midy gets, on the same MPE channels: note on/off,
  pitch bend, channel pressure, control changes (effects, vibrato) and program
  changes. When the port is chosen, the MPE zones and the pitch bend range (12
  semitones, as Midy) are sent to it.
- The notes on channel 10 (index 9) are drums for most receivers (the practice
  apps ignore them). Midy's upper zone has channel 9 as a member channel, so a
  note on it is sent on a free member channel while it is held. In drum mode,
  only the notes are sent, on channel 10.
- The practice apps score note-ons. If this app has a mode that slides between
  notes with pitch bend, use the mode that sends a note-on for every note
  instead, so that every note you slide to is scored.
- Web MIDI is needed only for the Web MIDI connection (Chrome, Edge; not
  available in Safari on iOS).
- Test: `deno test tests/midi-output_test.js` checks the bytes that
  `src/midi-output.js` builds.
