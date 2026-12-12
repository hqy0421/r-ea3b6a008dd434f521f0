import { readJsonData } from '../layout/markup.mjs';
import { profile } from '../profiles/plans.mjs';
import {
  canSign, deskRequest, fillForm, formRecipe, referenceRecipe, RunView
} from './session.mjs';
import { DeskView } from './views.mjs';

const config = readJsonData('desk-config');
const form = document.querySelector('#recipe-form');
const frames = document.querySelector('#frames');
const view = new DeskView();
let active;
let reference;
let launching = false;

function field(name) {
  return form.elements.namedItem(name);
}

function describe() {
  const preset = config.presets[field('preset').value];
  const intent = config.intents[field('intent').value];
  document.querySelector('#preset-hint').textContent = `${preset.hint} ${intent.caption}`;
}

function applyPreset() {
  const preset = field('preset').value;
  const selection = profile({ preset, intent: field('intent').value });
  fillForm(form, selection);
  describe();
}

function setup() {
  describe();
  view.update(undefined, undefined);
  void refreshArchive();
  void loadReplay();
}

function update() {
  view.update(active, reference);
}

async function loadReplay() {
  const id = new URLSearchParams(location.search).get('replay');
  if (!id) {
    return;
  }
  try {
    const proof = await deskRequest(`/api/proofs/${encodeURIComponent(id)}`);
    fillForm(form, proof.replay);
    describe();
    view.message('已载入这份签样的试跑配方');
  } catch (error) {
    view.message(error.message);
  }
}

async function refreshArchive() {
  try {
    view.showArchive(await deskRequest('/api/proofs'));
  } catch (error) {
    view.message(error.message);
  }
}

function comparisonGroup() {
  return `pair-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function begin(kind) {
  if (launching || !form.reportValidity()) {
    return;
  }
  launching = true;
  view.message('');
  try {
    const selected = formRecipe(form);
    const bundle = kind === 'warm' && active ? { ...active.run.recipe } : selected;
    const group = kind === 'compare' ? comparisonGroup() : undefined;
    const current = deskRequest('/api/runs', {
      ...bundle,
      mode: kind === 'compare' ? 'variant' : kind,
      ...(group ? { group } : {})
    });
    const comparison = kind === 'compare'
      ? deskRequest('/api/runs', referenceRecipe(selected, group))
      : undefined;
    const [candidate, baseline] = await Promise.all([current, comparison]);
    active?.dispose();
    reference?.dispose();
    frames.replaceChildren();
    frames.classList.toggle('compare-frames', Boolean(baseline));
    reference = baseline ? new RunView(frames, baseline, '参照轮', update) : undefined;
    active = new RunView(frames, candidate, reference ? '候选轮' : '当前轮', update);
    update();
  } catch (error) {
    view.message(error.message);
  } finally {
    launching = false;
  }
}

async function sign() {
  if (view.isSaving) {
    return;
  }
  const rounds = [reference, active].filter(Boolean);
  const saves = rounds.filter(run => canSign(run));
  if (!saves.length) {
    return;
  }
  const expected = rounds.length;
  view.isSaving = true;
  update();
  try {
    const proofs = [];
    for (const run of saves) {
      run.capture();
      proofs.push(await deskRequest('/api/proofs', {
        token: run.run.token,
        trace: run.sample
      }));
    }
    const names = proofs.map(proof => `${proof.roundLabel} ${proof.id}`).join(' · ');
    view.message(proofs.length > 1
      ? `已存签同组两轮：${names}`
      : expected > 1
        ? `同组另一轮未达条件，已存签：${names}`
        : `已存签：${names}`);
    view.linkProof(proofs.at(-1).id);
    await refreshArchive();
  } catch (error) {
    view.message(error.message);
  } finally {
    view.isSaving = false;
    update();
  }
}

function bind(id, action) {
  document.querySelector(`#${id}`).addEventListener('click', action);
}

window.addEventListener('message', event => {
  for (const run of [active, reference]) {
    if (run?.accepts(event)) {
      run.accept(event);
      return;
    }
  }
});
form.addEventListener('submit', event => {
  event.preventDefault();
  void begin('single');
});
field('preset').addEventListener('change', applyPreset);
field('intent').addEventListener('change', describe);

bind('compare', () => void begin('compare'));
bind('warm', () => void begin('warm'));
bind('capture', () => active?.capture());
bind('promote', () => active?.promote().catch(error => view.message(error.message)));
bind('retry', () => active?.command('retry'));
bind('annex-action', () => active?.command('annex'));
bind('revise', () => active?.command('revise'));
bind('urgent', () => active?.command('urgent'));
bind('sign', () => void sign());
bind('refresh-archive', () => void refreshArchive());

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => view.select(button.dataset.view));
}
setup();
