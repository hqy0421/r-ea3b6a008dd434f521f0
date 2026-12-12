import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listenPress } from '../server/app.mjs';
import { launchChromium, until } from './chromium.mjs';
import {
  inFrame, openDesk, selectRecipe, signCurrent, signPair, startCompare, startRun
} from './desk-driver.mjs';

test('Chromium 实际排版、资源竞争、签样与复跑入口', async t => {
  const press = await listenPress();
  t.after(press.close);
  const browser = await launchChromium();
  t.after(browser.close);
  const { channel } = browser;
  t.diagnostic(browser.browser.product);

  await openDesk(channel, press.url);
  const token = await startRun(channel);
  const hero = await inFrame(channel, "doc.querySelector('#cover-art').naturalWidth", '真实图稿到达');
  assert.equal(hero, 960);
  const resource = await inFrame(channel, `(() => {
    const roles = ['hero', 'draft', 'style'];
    const rows = win.performance.getEntriesByType('resource')
      .filter(row => roles.some(role => new URL(row.name).pathname.endsWith('/' + role)));
    if (!roles.every(role => rows.some(row => new URL(row.name).pathname.endsWith('/' + role)))) return null;
    return rows.map(row => ({ name: row.name, end: row.responseEnd, transfer: row.transferSize, protocol: row.nextHopProtocol }));
  })()`, '三项浏览器资源记录');
  for (const role of ['hero', 'draft', 'style']) {
    const row = resource.find(item => new URL(item.name).pathname.endsWith('/' + role));
    assert.ok(row.transfer > 0 && row.end > 0, role);
    assert.equal(row.protocol, 'http/1.1');
  }
  assert.ok(resource.every(row => new URL(row.name).pathname.includes(token)));
  const proofPath = await signCurrent(channel);
  await channel.go(press.url + proofPath);
  const read = await until(() => channel.evaluate("document.querySelector('.proof-sheet h1')?.textContent"), '已签交付页');
  assert.match(read, /河岸/);
  const replay = await channel.evaluate("document.querySelector('#replay-link').href");
  await openDesk(channel, replay);
  assert.ok(await startRun(channel));
});

test('并排校样保留窄版，参照与候选同条件，只比较优先计划', async t => {
  const press = await listenPress();
  t.after(press.close);
  const browser = await launchChromium();
  t.after(browser.close);
  const { channel } = browser;
  t.diagnostic(browser.browser.product);

  await openDesk(channel, press.url);
  await selectRecipe(channel, { preset: 'compare', intent: 'artwork' });
  const frames = await startCompare(channel);
  assert.equal(frames.length, 2);
  const [reference, candidate] = frames;
  assert.equal(reference.role, 'ref');
  assert.equal(candidate.role, 'variant');
  assert.equal(candidate.width, 390);
  assert.equal(reference.width, 390);
  assert.equal(candidate.height, reference.height);

  const measured = await until(() => channel.evaluate(`(() => {
    const rows = Array.from(document.querySelectorAll('#comparison table tr')).map(row =>
      Array.from(row.querySelectorAll('th, td')).map(cell => cell.textContent));
    return rows.length >= 3 ? rows : null;
  })()`), '两轮对照表出现');
  assert.deepEqual(measured[0].slice(1), ['参照轮', '候选轮']);
  const byLabel = Object.fromEntries(measured.slice(1).map(row => [row[0], row.slice(1)]));
  assert.deepEqual(byLabel['实测纸幅'], ['390 × 650', '390 × 650']);
  assert.deepEqual(byLabel['优先计划'], ['均衡交付', '图稿优先']);

  const links = await signPair(channel);
  const entries = await Promise.all(links.map(async href => {
    const id = href.split('/').pop();
    const proof = await fetch(`${press.url}/api/proofs/${id}`).then(response => response.json());
    return { id, mode: proof.selection.mode, group: proof.group };
  }));
  const candidateProof = `/proofs/${entries.find(entry => entry.mode === 'variant').id}`;
  const referenceProof = `/proofs/${entries.find(entry => entry.mode === 'ref').id}`;
  assert.notEqual(candidateProof, referenceProof);
  assert.equal(entries[0].group, entries[1].group);
  await channel.go(press.url + candidateProof);
  const candidateTitle = await until(
    () => channel.evaluate("document.querySelector('.proof-sheet h1')?.textContent"), '候选签样页');
  assert.match(candidateTitle, /北门日市/);
  const sameGroup = await until(() => channel.evaluate(`(() => {
    const heading = document.querySelector('.proof-group h2')?.textContent ?? '';
    return heading.includes('同组对照') ? heading : null;
  })()`), '候选页显示同组');
  const siblings = await channel.evaluate(`(() => Array.from(document.querySelectorAll('.proof-group li')).map(li => ({
    id: li.dataset.proofId,
    href: li.querySelector('a').getAttribute('href'),
    credential: li.querySelector('.credential').getAttribute('href')
  })))()`);
  assert.equal(siblings.length, 2);
  assert.ok(siblings.every(item => item.credential === `/api/proofs/${item.id}`));

  await channel.go(press.url + referenceProof);
  const referenceTitle = await until(
    () => channel.evaluate("document.querySelector('.proof-sheet h1')?.textContent"), '参照签样页');
  assert.match(referenceTitle, /北门日市/);
  const referenceEvidence = await channel.evaluate(`(() => ({
    group: Array.from(document.querySelectorAll('.proof-meta div')).find(div => div.querySelector('dt').textContent === '对照编号')?.querySelector('dd').textContent,
    round: Array.from(document.querySelectorAll('.proof-meta div')).find(div => div.querySelector('dt').textContent === '轮别')?.querySelector('dd').textContent
  }))()`);
  assert.match(referenceEvidence.group, /^pair-/);
  assert.equal(referenceEvidence.round, '参照轮');
  assert.notEqual(candidateProof, referenceProof);
});
