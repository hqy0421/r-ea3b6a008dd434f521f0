import { documentShell, escapeHtml, jsonData } from '../layout/markup.mjs';
import { roleLabel, roundLabels } from '../profiles/catalog.mjs';

function renderRoundLink(proof) {
  return `
      <li data-proof-id="${escapeHtml(proof.id)}">
        <a href="/proofs/${escapeHtml(proof.id)}">${escapeHtml(proof.roundLabel)} · ${escapeHtml(proof.paper)} · ${escapeHtml(proof.plan)}</a>
        <a class="credential" href="/api/proofs/${escapeHtml(proof.id)}" download="${escapeHtml(proof.id)}.json">保存本轮凭据</a>
      </li>`;
}

function renderGroup(proof, siblings) {
  if (!proof.group) {
    return '';
  }
  const rounds = siblings.length ? siblings : [{
    id: proof.id,
    roundLabel: roundLabels[proof.selection.mode] ?? proof.selection.mode,
    paper: proof.selection.paperLabel,
    plan: proof.selection.plan
  }];
  return `
  <section class="proof-group" aria-label="同组对照">
    <h2>同组对照 · ${escapeHtml(proof.group)}</h2>
    <p>本组共存 ${rounds.length} 轮签样；每轮各有独立页面与凭据。</p>
    <ul>${rounds.map(renderRoundLink).join('')}</ul>
  </section>`;
}

function renderAssets(proof) {
  return proof.placements.map(placement => {
    const src = `/paper-material/${proof.edition}/${placement.source}`;
    return `
  <figure class="proof-art" data-placement="${escapeHtml(placement.id)}" data-crop="${escapeHtml(placement.crop)}">
    <img src="${escapeHtml(src)}" alt="${escapeHtml(placement.label)}">
    <figcaption>${escapeHtml(placement.label)}</figcaption>
  </figure>`;
  }).join('');
}

function renderLine(line) {
  return `
    <li>
      <span>${escapeHtml(roleLabel(line.role))}</span>
      <span>${escapeHtml(line.initiator)}</span>
      <span>${escapeHtml(line.completion)} ms</span>
      <span>${escapeHtml(line.transfer)} B</span>
    </li>`;
}

function renderSummary(proof) {
  const rows = proof.resources.browser.map(renderLine).join('');
  const local = proof.resources.local.map(record => `
    <li>
      <span>${escapeHtml(roleLabel(record.role))} · 第 ${escapeHtml(record.requestId)} 次入线</span>
      <span>${escapeHtml(record.status)} · 线路 ${escapeHtml(record.lane)}</span>
      <span>${escapeHtml(record.completed ?? record.cancelled ?? '未结束')} ms</span>
    </li>`
  ).join('');
  return `
  <section class="evidence-summary" aria-label="签样证据">
    <h2>签样证据</h2>
    <dl class="proof-meta">
      <div><dt>轮次</dt><dd>${escapeHtml(proof.token)}</dd></div>
      <div><dt>轮别</dt><dd>${escapeHtml(roundLabels[proof.selection.mode] ?? proof.selection.mode)}</dd></div>
      <div><dt>对照编号</dt><dd>${escapeHtml(proof.group ?? '未编组')}</dd></div>
      <div><dt>存签</dt><dd><time datetime="${escapeHtml(proof.savedAt)}">${escapeHtml(proof.savedAt)}</time></dd></div>
      <div><dt>配方</dt><dd>${escapeHtml(proof.selection.plan)}</dd></div>
      <div><dt>采样截止</dt><dd>${escapeHtml(proof.selection.cutoffAt)} ms</dd></div>
      <div><dt>实际纸幅</dt><dd>${escapeHtml(proof.geometry.width)} × ${escapeHtml(proof.geometry.height)}</dd></div>
    </dl>
    <details>
      <summary>浏览器已收到的素材</summary>
      <ul class="proof-materials">${rows || '<li>本窗无已完成记录</li>'}</ul>
    </details>
    <details>
      <summary>配套印务交付记录</summary>
      <ul class="proof-materials">${local || '<li>本窗无交付记录</li>'}</ul>
    </details>
  </section>`;
}

export function renderPrint({ proof, siblings = [] }) {
  const { composition, edition, recipe } = proof;
  const body = composition.blocks.map(line => `<p>${escapeHtml(line)}</p>`).join('');
  const replay = new URLSearchParams({ replay: proof.id });
  return documentShell({
    title: `${composition.masthead} — 签样交付页`,
    styles: ['/app/press/print.css'],
    bodyClass: 'proof',
    module: '/app/press/print-page.mjs',
    body: `
<nav class="proof-actions" aria-label="签样操作">
  <a href="/">返回印务室</a>
  <a id="replay-link" href="/?${escapeHtml(replay.toString())}">按配方试跑</a>
  <a href="/api/proofs/${escapeHtml(proof.id)}" download="${escapeHtml(proof.id)}.json">保存本轮凭据</a>
  <button type="button" id="print">打印校样</button>
</nav>
<main class="proof-sheet" data-edition="${escapeHtml(edition)}" data-preset="${escapeHtml(recipe.preset)}">
  <header>
    <p class="proof-masthead">${escapeHtml(composition.masthead)}</p>
    <h1>${escapeHtml(composition.title)}</h1>
    <p class="proof-deck">${escapeHtml(composition.deck)}</p>
    <p id="signed-lead" class="proof-lead">${escapeHtml(composition.lead)}</p>
  </header>
  ${renderAssets(proof)}
  <section class="proof-body" aria-label="正文">${body}</section>
  ${renderSummary(proof)}
  ${renderGroup(proof, siblings)}
</main>
${jsonData('proof-reference', { id: proof.id, edition: proof.edition, group: proof.group ?? null })}
`
  });
}
