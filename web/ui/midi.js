// Web MIDI only exists on the main thread, so all MIDI passes through here.
// Several inputs and outputs can be on at once: what comes in from any input
// that is on reaches the patch, what the patch sends goes out on every output
// that is on (the midi channel tells devices apart). Ports are remembered by
// name, ids are not stable across replugging.

// the stored form: inputs null (all, also ones plugged in later) or a list
// of names, outputs a list of names; older patches kept one name each, '' for
// all inputs or no output
function inNames(v) {
  if (v == null || v === '') return null;
  return Array.isArray(v) ? [...v] : [v];
}
function outNames(v) {
  if (v == null || v === '') return [];
  return Array.isArray(v) ? [...v] : [v];
}

export class Midi {
  constructor({ inList, outList, onMessage }) {
    this.inList = inList;
    this.outList = outList;
    this.onMessage = onMessage;
    this.access = null;
    this.ins = null;
    this.outs = [];
  }

  async enable() {
    if (!navigator.requestMIDIAccess) throw new Error('this browser has no web midi');
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.access.onstatechange = () => this.refresh();
    this.refresh();
  }

  setPorts(ins, outs) {
    this.ins = inNames(ins);
    this.outs = outNames(outs);
    if (this.access) this.refresh();
  }

  get ports() {
    return { in: this.ins && [...this.ins], out: [...this.outs] };
  }

  listens(name) {
    return !this.ins || this.ins.includes(name);
  }

  refresh() {
    const inputs = [...this.access.inputs.values()];
    const outputs = [...this.access.outputs.values()];
    for (const port of inputs) {
      port.onmidimessage = (e) => {
        if (this.listens(port.name)) this.onMessage([...e.data]);
      };
    }
    this.fillInputs(inputs.map((p) => p.name));
    this.fillOutputs(outputs.map((p) => p.name));
  }

  fillInputs(names) {
    const rows = [row('all inputs', !this.ins, (on) => {
      this.ins = on ? null : [];
      this.refresh();
    })];
    for (const name of withMissing(names, this.ins ?? [])) {
      rows.push(row(label(name, names), this.listens(name), (on) => {
        const now = this.ins ?? names;
        this.ins = on ? [...now, name] : now.filter((n) => n !== name);
        this.refresh();
      }));
    }
    if (!names.length) rows.push(note('no midi inputs connected'));
    this.inList.replaceChildren(...rows);
  }

  fillOutputs(names) {
    const rows = withMissing(names, this.outs).map((name) => row(label(name, names), this.outs.includes(name), (on) => {
      this.outs = on ? [...this.outs, name] : this.outs.filter((n) => n !== name);
      this.refresh();
    }));
    if (!names.length) rows.push(note('no midi outputs connected'));
    this.outList.replaceChildren(...rows);
  }

  send(data) {
    if (!this.access || !this.outs.length) return;
    for (const port of this.access.outputs.values()) {
      if (!this.outs.includes(port.name)) continue;
      for (let i = 0; i < data.length; i += 3) {
        if (data[i] >= 0xf8) port.send([data[i]]);
        else port.send([data[i], data[i + 1], data[i + 2]]);
      }
    }
  }
}

// the connected ports, then the chosen ones that are not connected now
const withMissing = (names, chosen) => [...names, ...chosen.filter((n) => !names.includes(n))];
const label = (name, names) => (names.includes(name) ? name : `${name} (missing)`);

function row(text, checked, onChange) {
  const el = document.createElement('label');
  el.className = 'menu-check';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = checked;
  box.addEventListener('change', () => onChange(box.checked));
  el.append(box, text);
  return el;
}

function note(text) {
  const el = document.createElement('p');
  el.className = 'menu-note';
  el.textContent = text;
  return el;
}
