import assert from 'node:assert/strict';
import { test } from 'node:test';
import { materialFor } from '../delivery/materials.mjs';
import { profile, declaredPriority, placementPlan } from '../profiles/plans.mjs';
import { Archive } from '../press/archive.mjs';
import { createProof } from '../press/record.mjs';
import { proofId } from '../press/validation.mjs';
import { listenPress } from '../server/app.mjs';

test('刊物配方给出带边界的本机交付条件', () => {
  const narrow = profile({ preset: 'narrow', intent: 'artwork' });
  assert.equal(narrow.paper, 'narrow');
  assert.equal(narrow.heroDelay, 850);
  assert.equal(declaredPriority(narrow.intent, 'hero'), 'high');
  assert.throws(() => profile({ slots: 0 }), RangeError);
  assert.equal(placementPlan(profile({ preset: 'shared' })).length, 2);
});

test('自有图稿提供实际尺寸和指定样式类型', () => {
  const recipe = profile({ preset: 'narrow' });
  const image = materialFor(recipe, 'hero', 'hero-narrow');
  assert.equal(image.contentType, 'image/svg+xml; charset=utf-8');
  assert.match(image.parts[0].toString(), /width="360" height="480"/);
  assert.match(materialFor(recipe, 'style', '').parts[0].toString(), /--editorial-accent/);
});

test('存签归档按值持有证据并有正常查阅入口', () => {
  const archive = new Archive();
  const entry = {
    id: 'proof-native',
    token: 'native1',
    savedAt: new Date().toISOString(),
    composition: { masthead: '样刊', title: '本机签样' },
    selection: { plan: '试印', paperLabel: '宽版', mode: 'single' }
  };
  archive.save(entry);
  entry.composition.title = '另一条';
  assert.equal(archive.open('proof-native').composition.title, '本机签样');
  assert.equal(archive.list()[0].token, 'native1');
});

test('回环 HTTP 入口交付真实正文并记下服务器时序', async t => {
  const press = await listenPress();
  t.after(press.close);
  const page = await fetch(press.url);
  assert.match(await page.text(), /首屏印务室/);
  const created = await fetch(`${press.url}/api/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ draftDelay: 60 })
  });
  assert.equal(created.status, 201);
  const run = await created.json();
  const received = await fetch(`${press.url}/assets/${run.token}/draft`);
  assert.match(received.headers.get('server-timing'), /wait;dur=60/);
  assert.match(await received.text(), /press:draft/);
  const ledger = await fetch(`${press.url}/api/runs/${run.token}/ledger`).then(response => response.json());
  assert.equal(ledger.records[0].role, 'draft');
  assert.ok(ledger.records[0].completed >= ledger.records[0].dispatched + 55);
});

function traceFor(recipe, at = 500) {
  return {
    at,
    readableAt: 120,
    resourceTime: [],
    shifts: [],
    paint: {},
    document: { headline: '标题', deck: '引言', lead: '导语', body: [] },
    geometry: { width: 390, height: 650, lead: { state: 'delivered' } }
  };
}

function runFor(recipe, token, mode, group) {
  return {
    token,
    group,
    mode,
    recipe,
    lanes: { snapshot: () => ({ records: [] }) }
  };
}

test('同组两轮的存签各自独立且能按组同时取出', () => {
  const recipe = profile({ preset: 'compare', intent: 'artwork' });
  const archive = new Archive();
  const group = 'pair-test01';
  const candidate = createProof({
    run: runFor(recipe, 'aaaa1111', 'variant', group),
    trace: traceFor(recipe)
  });
  const baseline = createProof({
    run: runFor({ ...recipe, intent: 'balanced' }, 'bbbb2222', 'ref', group),
    trace: traceFor(recipe)
  });
  assert.notEqual(candidate.id, baseline.id);
  assert.equal(candidate.group, group);
  assert.equal(baseline.group, group);
  const savedCandidate = archive.save(candidate);
  const savedBaseline = archive.save(baseline);
  assert.equal(archive.list().length, 2);
  assert.equal(savedCandidate.roundLabel, '候选轮');
  assert.equal(savedBaseline.roundLabel, '参照轮');
  assert.deepEqual(
    archive.group(group).map(proof => proof.id).sort(),
    [candidate.id, baseline.id].sort()
  );
  assert.equal(archive.open(candidate.id).selection.mode, 'variant');
  assert.equal(archive.open(baseline.id).selection.mode, 'ref');
});

test('重复存签同一轮不会覆盖同组另一轮', () => {
  const recipe = profile({ preset: 'compare', intent: 'artwork' });
  const archive = new Archive();
  const group = 'pair-test02';
  archive.save(createProof({ run: runFor(recipe, 'cccc3333', 'variant', group), trace: traceFor(recipe) }));
  archive.save(createProof({ run: runFor(recipe, 'dddd4444', 'ref', group), trace: traceFor(recipe) }));
  const again = createProof({ run: runFor(recipe, 'cccc3333', 'variant', group), trace: traceFor(recipe) });
  archive.save(again);
  assert.equal(archive.list().length, 2);
  assert.equal(archive.group(group).length, 2);
});

test('签样 id 同时带上轮别与轮次，避免不同轮互相覆盖', () => {
  const a = proofId('river-news', 'variant', 'aaaa1111');
  const b = proofId('river-news', 'ref', 'bbbb2222');
  assert.notEqual(a, b);
  assert.match(a, /^sheet-river-news-variant-/);
  assert.match(b, /^sheet-river-news-ref-/);
});

test('复跑配方保留原本的优先意图', () => {
  const recipe = profile({ preset: 'compare', intent: 'artwork' });
  const proof = createProof({ run: runFor(recipe, 'eeee5555', 'variant', 'pair-test03'), trace: traceFor(recipe) });
  assert.equal(proof.replay.intent, 'artwork');
  assert.equal(proof.replay.paper, recipe.paper);
});
