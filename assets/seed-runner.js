// Seed-runner — injected into the enriched TC HTML to wire per-TC CTAs to DATASEEDER.

(function () {
  const DATASEEDER_URL = 'http://localhost:3000';
  const PLAN_BOOK_URL = './tc-plans.json';
  let planBook = null;

  // --- Load plan book ---
  fetch(PLAN_BOOK_URL)
    .then((r) => r.json())
    .then((data) => {
      planBook = data;
      console.log('[wiom-seed] plan book loaded:', Object.keys(data.plans).length, 'plans');
      bindCtas();
    })
    .catch((e) => console.error('[wiom-seed] failed to load plan book', e));

  // --- Resolve step references in a plan to full step objects ---
  function resolveSteps(stepNames) {
    if (!Array.isArray(stepNames)) return [];
    return stepNames.map((name) => {
      if (typeof name === 'object') return name; // already resolved
      const step = planBook.common_steps[name];
      if (!step) throw new Error(`Unknown step: ${name}`);
      return step;
    });
  }

  // --- Observe DOM for tc-cards as they render, then inject CTAs ---
  function bindCtas() {
    const bindAll = () => {
      document.querySelectorAll('.tc-card').forEach((card) => {
        if (card.dataset.seedBound) return;
        const tcId = card.dataset.tcid;
        if (!tcId) return;
        const plan = planBook.plans[tcId];
        if (!plan) return;

        card.dataset.seedBound = 'true';
        injectCtaInto(card, tcId, plan);
      });
    };

    // Initial bind
    bindAll();

    // Re-bind whenever renderSections() gets called (on filters, tabs, etc.)
    const container = document.getElementById('sections-container');
    if (container) {
      const mo = new MutationObserver(() => bindAll());
      mo.observe(container, { childList: true, subtree: true });
    }
  }

  function injectCtaInto(card, tcId, plan) {
    const header = card.querySelector('.tc-header');
    if (!header) return;
    const tagsArea = header.querySelector('.tc-tags');
    if (!tagsArea) return;

    // Inject badges at end of tag area
    const seedBtn = document.createElement('button');
    seedBtn.className = 'seed-cta seed-idle';
    seedBtn.title = `Seed data for ${tcId}`;
    seedBtn.textContent = 'Seed';
    seedBtn.onclick = (e) => { e.stopPropagation(); runSeed(tcId, plan, card, seedBtn); };

    const infoBtn = document.createElement('span');
    infoBtn.className = 'seed-info-icon';
    infoBtn.title = 'Last seed trace';
    infoBtn.textContent = 'ℹ';
    infoBtn.onclick = (e) => { e.stopPropagation(); toggleInfoPanel(card); };

    tagsArea.appendChild(seedBtn);
    tagsArea.appendChild(infoBtn);

    // Inject the info panel inside tc-body
    const body = card.querySelector('.tc-body');
    if (body) {
      const panel = document.createElement('div');
      panel.className = 'seed-info-panel';
      panel.style.display = 'none';
      panel.innerHTML = `<div class="tc-field"><div class="tc-field-label">Seed Trace</div><div class="seed-trace-body tc-field-value">No seed run yet. Click <b>Seed</b>.</div></div>`;
      body.appendChild(panel);
    }

    // Classification preview badge
    const classSpan = document.createElement('span');
    classSpan.className = `seed-class seed-class-${plan.classification || 'standard'}`;
    classSpan.textContent = shortClass(plan.classification);
    classSpan.title = plan.classification;
    tagsArea.appendChild(classSpan);
  }

  function shortClass(cls) {
    switch (cls) {
      case 'ui-only': return 'UI';
      case 'state-rotation': return 'ROT';
      case 'bug-blocked': return 'BLK';
      case 'standard': default: return 'STD';
    }
  }

  const LAST_TC_KEY = 'wiom_seed_last_tc';

  function getLastTc() {
    try { return JSON.parse(localStorage.getItem(LAST_TC_KEY) || 'null'); } catch { return null; }
  }
  function setLastTc(tcId, plan) {
    // Persist only what's needed to run the revert later
    const toStore = { tc_id: tcId, revert_after: plan.revert_after || [] };
    localStorage.setItem(LAST_TC_KEY, JSON.stringify(toStore));
  }
  function clearLastTc() { localStorage.removeItem(LAST_TC_KEY); }

  async function postPlan(tcId, stepObjects, classification, knownBugs, notes) {
    const payload = {
      tc_id: tcId,
      plan: {
        classification: classification || 'standard',
        steps: stepObjects,
        revert_after: [],
        known_bugs: knownBugs || [],
        notes: notes || '',
      },
    };
    const res = await fetch(`${DATASEEDER_URL}/api/seed/tc-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.json();
  }

  async function runSeed(tcId, plan, card, btn) {
    btn.disabled = true;
    btn.textContent = 'Seeding…';
    btn.className = 'seed-cta seed-running';

    const combinedTrace = [];
    let revertRan = null;

    // 1. Pre-revert: if last TC was different and had revert steps, run them first
    const last = getLastTc();
    if (last && last.tc_id !== tcId && last.revert_after && last.revert_after.length > 0) {
      const revertSteps = resolveSteps(last.revert_after);
      const revertResult = await postPlan(`pre-revert-${last.tc_id}`, revertSteps, 'standard', [], `Auto-revert of previous TC ${last.tc_id} before seeding ${tcId}`);
      revertResult.steps.forEach((s) => combinedTrace.push({ ...s, name: `pre-revert [${last.tc_id}]: ${s.name}`, revert: true }));
      revertRan = last.tc_id;
    }

    // 2. Run this TC's seed steps
    try {
      const resolvedSteps = resolveSteps(plan.steps || []);
      const result = await postPlan(tcId, resolvedSteps, plan.classification, plan.known_bugs, plan.notes);
      result.steps.forEach((s) => combinedTrace.push(s));

      // Merge result + combined trace
      const finalResult = {
        ...result,
        steps: combinedTrace,
        summary: revertRan
          ? `Auto-reverted previous TC ${revertRan}. Then: ${result.summary}`
          : result.summary,
      };

      // Persist this TC as last-seeded so future seeds can revert from here
      setLastTc(tcId, plan);

      renderResult(card, btn, finalResult);
    } catch (err) {
      renderResult(card, btn, { ok: false, error: err.message, summary: err.message, steps: combinedTrace });
    }
  }

  function renderResult(card, btn, data) {
    btn.disabled = false;
    let cls, label;
    if (!data.ok) { cls = 'seed-fail'; label = 'Failed'; }
    else if (data.method_summary === 'blocked') { cls = 'seed-blocked'; label = 'Blocked'; }
    else if (data.method_summary === 'db-seeded') { cls = 'seed-db'; label = 'DB-seeded'; }
    else if (data.method_summary === 'none') { cls = 'seed-none'; label = 'UI only'; }
    else { cls = 'seed-ok'; label = 'System'; }
    btn.className = `seed-cta ${cls}`;
    btn.textContent = label;
    btn.title = data.summary || '';

    // Populate info panel
    const panel = card.querySelector('.seed-info-panel');
    if (panel) {
      const body = panel.querySelector('.seed-trace-body');
      body.innerHTML = buildTraceHtml(data);
      panel.style.display = 'block';
    }

    // Auto-open tc-body so user can see the trace
    const bodyEl = card.querySelector('.tc-body');
    if (bodyEl && !bodyEl.classList.contains('open')) bodyEl.classList.add('open');
  }

  function buildTraceHtml(data) {
    const methodSummary = data.method_summary || 'n/a';
    const bugs = (data.known_bugs && data.known_bugs.length)
      ? `<div class="seed-bug-line"><b>Known bugs:</b> ${data.known_bugs.join(', ')}</div>`
      : '';
    const notes = data.notes ? `<div class="seed-note-line"><b>Notes:</b> ${escapeHtml(data.notes)}</div>` : '';
    const summary = `<div class="seed-summary"><b>Summary:</b> ${escapeHtml(data.summary || '')}</div>`;
    const methodBadge = `<div class="seed-summary"><b>Method:</b> <code>${methodSummary}</code></div>`;
    const steps = (data.steps || []).map((s, i) => {
      const statusIcon = s.ok ? '✓' : (s.tolerated ? '○' : '✗');
      const statusClass = s.ok ? 'ok' : (s.tolerated ? 'tol' : 'err');
      const revertTag = s.revert ? ' <span class="seed-revert-tag">revert</span>' : '';
      return `
        <div class="seed-step seed-step-${statusClass}">
          <div class="seed-step-head">
            <span class="seed-step-icon">${statusIcon}</span>
            <span class="seed-step-name">${escapeHtml(s.name || '')}${revertTag}</span>
            <span class="seed-step-type">${s.type}</span>
            <span class="seed-step-status">HTTP ${s.status}${s.duration_ms ? ` · ${s.duration_ms}ms` : ''}</span>
          </div>
          <div class="seed-step-detail">
            <div><b>${escapeHtml(s.description || '')}</b></div>
            <div><code>${escapeHtml(s.dataseeder_route || '')}</code></div>
            <pre class="seed-step-response">${escapeHtml(s.response_snippet || '')}</pre>
          </div>
        </div>
      `;
    }).join('');
    return summary + methodBadge + bugs + notes + `<div class="seed-steps">${steps || '<em>No steps executed.</em>'}</div>`;
  }

  function toggleInfoPanel(card) {
    const panel = card.querySelector('.seed-info-panel');
    if (!panel) return;
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    const bodyEl = card.querySelector('.tc-body');
    if (bodyEl && panel.style.display === 'block' && !bodyEl.classList.contains('open')) bodyEl.classList.add('open');
  }

  function escapeHtml(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
