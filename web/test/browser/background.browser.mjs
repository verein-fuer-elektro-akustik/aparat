// Audio goes on without the window's focus: a context the browser paused is
// started again, and a lock keeps the page from being frozen in the background.

export default async ({ ev, go, ok, sleep, site }) => {
  await go(`${site}/aparat/`);
  const held = `navigator.locks.query().then((q) => q.held.filter((l) => l.name === 'aparat.audio').length)`;
  ok(await ev(held) === 0, 'no lock before audio runs');
  await ev(`document.getElementById('start').click()`);
  await sleep(1200);
  ok(await ev('aparat.audio.ctx.state') === 'running', 'audio runs');
  ok(await ev(held) === 1, 'the lock is held while audio runs');

  // losing the focus changes nothing
  await ev(`window.dispatchEvent(new Event('blur')); 0`);
  await sleep(300);
  const t0 = await ev('aparat.audio.ctx.currentTime');
  await sleep(500);
  ok(await ev('aparat.audio.ctx.currentTime') > t0 + 0.3, 'time goes on after the window lost the focus');

  // paused from outside: it starts again
  await ev(`aparat.audio.ctx.suspend().then(() => 0)`);
  await sleep(500);
  ok(await ev('aparat.audio.ctx.state') === 'running', 'a paused context runs again');
  const t1 = await ev('aparat.audio.ctx.currentTime');
  await sleep(500);
  ok(await ev('aparat.audio.ctx.currentTime') > t1 + 0.3, 'and its time goes on');

  await ev(`document.getElementById('start').click()`);
  await sleep(500);
  ok(await ev('aparat.audio.running') === false, 'stopped');
  ok(await ev(held) === 0, 'the lock is given back');

  // a second start takes it again
  await ev(`document.getElementById('start').click()`);
  await sleep(1200);
  ok(await ev(held) === 1, 'held again after a restart');
};
