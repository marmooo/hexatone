// midi-output.js の確認: Midy と同じ MPE のチャンネルで送ること、チャンネル 10 (index 9) を避けること、
// ドラムのときの送り方を、送ったバイト列で確かめる。
//
// 実行:  deno test tests/midi-output_test.js

import { MidiOutput, webMidiLinkMessage } from "../src/midi-output.js";

function assertEquals(actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}
function assert(condition, detail = "") {
  if (!condition) throw new Error(detail || "assertion failed");
}

function setup() {
  const sent = [];
  const output = new MidiOutput();
  output.attach((bytes) => sent.push(bytes.slice()));
  sent.length = 0;
  return { output, sent };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

Deno.test("接続: MPE ゾーンとピッチベンドの幅", () => {
  const sent = [];
  new MidiOutput().attach((bytes) => sent.push(bytes.slice()));
  assert(
    sent.some((b) => same(b, [0xb0, 6, 7])),
    "下の MPE ゾーン (チャンネル 0、メンバー 7)",
  );
  assert(
    sent.some((b) => same(b, [0xbf, 6, 7])),
    "上の MPE ゾーン (チャンネル 15、メンバー 7)",
  );
  const rangeChannels = sent.filter((b) =>
    b.length === 3 && (b[0] & 0xf0) === 0xb0 && b[1] === 6 && b[2] === 12
  )
    .map((b) => b[0] & 0x0f);
  // ピッチベンドの幅 12 半音を、メンバー (チャンネル 9 以外の 1-14) に
  assertEquals(rangeChannels, [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14]);
});

Deno.test("未接続: 何も送らず、例外にならない", () => {
  const output = new MidiOutput();
  output.noteOn(1, 60, 127);
  output.pitchBend(1, 8192);
});

Deno.test("ノートオン・オフが同じチャンネル", () => {
  const { output, sent } = setup();
  output.noteOn(1, 60, 127);
  output.noteOff(1, 60);
  assertEquals(sent, [[0x91, 60, 127], [0x81, 60, 64]]);
});

Deno.test("ベロシティ 0 は 1 にする", () => {
  // ベロシティ 0 はノートオフになるので、1 にする
  const { output, sent } = setup();
  output.noteOn(1, 60, 0);
  assertEquals(sent, [[0x91, 60, 1]]);
});

Deno.test("ピッチベンド・プレッシャー・CC・プログラム", () => {
  const { output, sent } = setup();
  output.pitchBend(2, 8192 + 100);
  output.channelPressure(2, 90);
  output.controlChange(0, 91, 64);
  output.programChange(0, 4);
  assertEquals(sent, [[0xe2, 8292 & 0x7f, 8292 >> 7], [0xd2, 90], [
    0xb0,
    91,
    64,
  ], [0xc0, 4]]);
});

Deno.test("チャンネル 9 の音は別のチャンネルに送る", () => {
  // チャンネル 9 (上のゾーンのメンバー) のノートは、空いている別のチャンネルに送る。
  // 曲が終わるまで同じチャンネル
  const { output, sent } = setup();
  output.noteOn(9, 62, 127);
  output.pitchBend(9, 8192);
  output.noteOff(9, 62);
  const channels = sent.map((b) => b[0] & 0x0f);
  assert(
    channels.every((c) => c !== 9),
    `チャンネル 9 に送らない: ${JSON.stringify(sent)}`,
  );
  assert(
    new Set(channels).size === 1,
    "ノートオンから離すまで、同じチャンネル",
  );
  output.releaseChannel(9);
});

Deno.test("使われているチャンネルは避ける", () => {
  const { output, sent } = setup();
  output.noteOn(14, 60, 127); // 14 を使っている
  sent.length = 0;
  output.noteOn(9, 62, 127);
  assertEquals(sent, [[0x9d, 62, 127]]); // 14 の次の 13
});

Deno.test("離したあとの選びなおし", () => {
  const { output, sent } = setup();
  output.noteOn(9, 62, 127);
  output.noteOff(9, 62);
  output.releaseChannel(9);
  output.noteOn(14, 60, 127);
  sent.length = 0;
  output.noteOn(9, 64, 127);
  assertEquals(sent[0][0] & 0x0f, 13);
});

Deno.test("ドラム: ノートだけをチャンネル 10 に", () => {
  // ドラム: 音符はチャンネル 10 (index 9) だけ。ベンドなどは送らない
  const { output, sent } = setup();
  output.setDrum(0, true);
  output.noteOn(3, 36, 127);
  output.pitchBend(3, 9000);
  output.channelPressure(3, 50);
  output.controlChange(0, 91, 10);
  output.programChange(0, 0);
  output.noteOff(3, 36);
  assertEquals(sent, [[0x99, 36, 127], [0x89, 36, 64]]);
  output.setDrum(0, false);
  sent.length = 0;
  output.programChange(0, 4);
  assertEquals(sent, [[0xc0, 4]]); // ドラムをやめると、プログラムを送る
});

Deno.test("ドラムは手ごと", () => {
  const { output, sent } = setup();
  output.setDrum(1, true);
  output.noteOn(3, 60, 127); // 下の手 (ドラムではない)
  output.noteOn(10, 36, 127); // 上の手 (ドラム)
  assertEquals(sent, [[0x93, 60, 127], [0x99, 36, 127]]);
});

Deno.test("切断: 全チャンネルにオールノートオフ", () => {
  const sent = [];
  const output = new MidiOutput();
  output.attach((bytes) => sent.push(bytes.slice()));
  sent.length = 0;
  output.detach();
  const off = sent.filter((b) => b[1] === 123).map((b) => b[0] & 0x0f);
  assert(off.length === 16 && new Set(off).size === 16, JSON.stringify(off));
  sent.length = 0;
  output.noteOn(1, 60, 127);
  assertEquals(sent.length, 0); // 切断後は送らない
});

Deno.test("WebMidiLink: 16 進文字列", () => {
  assertEquals(webMidiLinkMessage([0x90, 60, 127]), "midi,90,3c,7f");
  assertEquals(webMidiLinkMessage([0xb0, 123, 0]), "midi,b0,7b,0");
});
