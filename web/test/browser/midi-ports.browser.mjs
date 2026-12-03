// Several midi inputs and outputs at once, with a fake Web MIDI: messages
// from every input that is ticked reach the patch, what the patch sends goes
// to every output that is ticked; the choice is kept with the patch, and
// patches from before (one port name each) still load.

export default async ({ ev, go, ok, sleep, site }) => {
  await go(`${site}/aparat/`);
  await ev(`(() => {
    const port = (name) => ({ name, sent: [], onmidimessage: null, send(d) { this.sent.push(d); } });
    const inputs = new Map([['a', port('keys A')], ['b', port('pads B')], ['c', port('knobs C')]]);
    const outputs = new Map([['x', port('synth X')], ['y', port('synth Y')], ['z', port('drums Z')]]);
    window.fakeMidi = { inputs, outputs, onstatechange: null };
    navigator.requestMIDIAccess = async () => window.fakeMidi;
    window.heard = [];
    const real = aparat.midi.onMessage;
    aparat.midi.onMessage = (d) => { window.heard.push(d[1]); real(d); };
  })(); 0`);
  await ev(`document.getElementById('midi').click()`);
  await sleep(200);
  const rows = (id) => ev(`[...document.querySelectorAll('#${id} label')].map(l => (l.querySelector('input').checked ? '+' : '-') + l.textContent).join(', ')`);
  ok(await rows('midiIn') === '+all inputs, +keys A, +pads B, +knobs C', `inputs: ${await rows('midiIn')}`);
  ok(await rows('midiOut') === '-synth X, -synth Y, -drums Z', `outputs: ${await rows('midiOut')}`);

  const tick = (id, text) => ev(`(() => { const l = [...document.querySelectorAll('#${id} label')].find(l => l.textContent === ${JSON.stringify(text)}); l.querySelector('input').click(); })(); 0`);
  const play = (key, note) => ev(`fakeMidi.inputs.get('${key}').onmidimessage({ data: new Uint8Array([0x90, ${note}, 100]) }); 0`);

  await play('a', 1); await play('b', 2); await play('c', 3);
  ok(await ev('heard.join()') === '1,2,3', `all inputs heard: ${await ev('heard.join()')}`);

  // leave out one input: the others are still heard
  await tick('midiIn', 'pads B');
  ok(await rows('midiIn') === '-all inputs, +keys A, -pads B, +knobs C', `one left out: ${await rows('midiIn')}`);
  await ev('heard.length = 0');
  await play('a', 1); await play('b', 2); await play('c', 3);
  ok(await ev('heard.join()') === '1,3', `two inputs heard: ${await ev('heard.join()')}`);

  // two outputs: both get what the patch sends
  await tick('midiOut', 'synth X');
  await tick('midiOut', 'drums Z');
  await ev(`aparat.midi.send([0x90, 60, 100, 0xf8, 0, 0])`);
  const sent = (k) => ev(`JSON.stringify(fakeMidi.outputs.get('${k}').sent)`);
  ok(await sent('x') === '[[144,60,100],[248]]' && await sent('z') === '[[144,60,100],[248]]' && await sent('y') === '[]', `sent to X and Z: ${await sent('x')} ${await sent('y')} ${await sent('z')}`);

  // kept with the patch
  const saved = await ev(`JSON.stringify(aparat.midi.ports)`);
  ok(saved === '{"in":["keys A","knobs C"],"out":["synth X","drums Z"]}', `ports: ${saved}`);

  // an older patch with one name each; a port that is not connected shows as missing
  await ev(`aparat.midi.setPorts('pads B', 'old synth')`);
  ok(await rows('midiIn') === '-all inputs, -keys A, +pads B, -knobs C', `old patch input: ${await rows('midiIn')}`);
  ok(await rows('midiOut') === '-synth X, -synth Y, -drums Z, +old synth (missing)', `old patch output: ${await rows('midiOut')}`);
  await ev(`aparat.midi.setPorts('', '')`);
  ok(await rows('midiIn') === '+all inputs, +keys A, +pads B, +knobs C' && await rows('midiOut') === '-synth X, -synth Y, -drums Z', 'empty names: all inputs, no output');

  // ticking all inputs again, and a device plugged in later is heard too
  await tick('midiIn', 'keys A');
  await tick('midiIn', 'all inputs');
  ok(await rows('midiIn') === '+all inputs, +keys A, +pads B, +knobs C', `all again: ${await rows('midiIn')}`);
  await ev(`fakeMidi.inputs.set('d', { name: 'new D', onmidimessage: null }); fakeMidi.onstatechange(); 0`);
  await ev('heard.length = 0');
  await play('d', 4);
  ok(await ev('heard.join()') === '4', 'a device plugged in later is heard');

  // the menu stays open while ticking
  await ev(`document.querySelector('[data-menu="midi"] .menu-title').click()`);
  await tick('midiOut', 'synth Y');
  ok(await ev(`!document.querySelector('[data-menu="midi"] .menu-items').hidden`), 'the menu stays open');
};
