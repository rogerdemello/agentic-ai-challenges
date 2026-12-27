const byId = (id) => document.getElementById(id);
const announce = (text) => { byId('announcement').textContent = text; };

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function list(items, ordered = false) {
  const node = element(ordered ? 'ol' : 'ul');
  for (const item of items) {
    const row = element('li');
    row.append(item);
    node.append(row);
  }
  return node;
}

function button(text, callback, className = 'secondary') {
  const control = element('button', text, className);
  control.type = 'button';
  control.addEventListener('click', callback);
  return control;
}

function download(name, body) {
  const type = name.endsWith('.json') ? 'application/json' : 'text/markdown';
  const url = URL.createObjectURL(new Blob([body], {type}));
  const link = element('a');
  Object.assign(link, {href: url, download: name});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('Download started.');
}

function resultTitle(title, description, action) {
  const header = element('header', undefined, 'result-title');
  const text = element('div');
  text.append(element('h3', title));
  if (description) text.append(element('p', description));
  header.append(text);
  if (action) header.append(action);
  return header;
}

async function api(path, data) {
  const options = data === undefined ? {} : {method: 'POST'};
  if (data instanceof FormData) options.body = data;
  else if (data !== undefined) {
    options.headers = {'Content-Type': 'application/json'};
    options.body = JSON.stringify(data);
  }
  const response = await fetch(path, options);
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const problem = result?.detail;
    throw new Error(Array.isArray(problem) ? problem.map((item) => item.msg).join(' ') : problem || 'The request did not complete.');
  }
  return result;
}

function handle(form, output, pending, callback, busyRegion = output) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busyRegion.getAttribute('aria-busy') === 'true') return;
    const data = new FormData(form);
    const buttons = Array.from(form.querySelectorAll('button:not(:disabled)'));
    buttons.forEach((button) => { button.disabled = true; });
    const status = element('p', pending, 'status request-status');
    output.querySelector(':scope > .request-status')?.remove();
    busyRegion.setAttribute('aria-busy', 'true');
    output.prepend(status);
    announce(pending);
    try {
      await callback(data, event.submitter);
      status.remove();
      announce('Results ready.');
    } catch (error) {
      status.className = 'error request-status';
      status.textContent = error.message;
      announce(error.message);
    } finally {
      busyRegion.setAttribute('aria-busy', 'false');
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
}

const examples = {
  recruiting: {description: 'Agentic AI Engineer\nBuild and deploy agent workflows with human review.\nRequired: Python, LangGraph, FastAPI'},
  operations: {
    objective: 'Raise seven-day trial onboarding activation from 40% to 55% in six weeks',
    brief: 'Over the last four weeks, 80 of 200 trial teams completed onboarding within seven days.\nMost onboarding drop-off happened at the team invitation step.\nEngineering can support one small change in the next two weeks.',
    brief2: 'Five of eight onboarding interviewees wanted to explore the workspace before inviting teammates.\nTwo customers said the invitation email was easy to miss.'
  }
};

for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', () => {
    for (const [id, value] of Object.entries(examples[button.dataset.example])) byId(id).value = value;
    if (button.dataset.example === 'operations') byId('brief-details').open = true;
    if (button.dataset.example === 'recruiting') {
      byId('requirements').value = '';
      byId('include_demo').checked = true;
    }
  });
}

const tabs = Array.from(document.querySelectorAll('[data-tab]'));
function showTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    byId(tab.dataset.tab).hidden = !selected;
    if (selected) {
      tab.setAttribute('aria-current', 'page');
      byId('current-workflow').textContent = {research: 'Research', recruiting: 'Recruiting', operations: 'Startup operations'}[name];
    }
    else tab.removeAttribute('aria-current');
  }
}
function showRoute() {
  const route = location.hash.slice(1);
  if (tabs.some((tab) => tab.dataset.tab === route)) showTab(route);
  else if (!route) showTab('research');
}
window.addEventListener('hashchange', showRoute);
showRoute();

const question = byId('question');
function countQuestion() {
  byId('question-count').textContent = `${question.value.length} / ${question.maxLength}`;
}
question.addEventListener('input', countQuestion);
countQuestion();
for (const prompt of document.querySelectorAll('[data-prompt]')) {
  prompt.addEventListener('click', () => {
    question.value = prompt.dataset.prompt;
    countQuestion();
    question.focus();
  });
}
question.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    question.form.requestSubmit();
  }
});

const researchOutput = byId('research-output');
function researchMarkdown(report) {
  const lines = ['# Research report', '', report.question, '', '## Queries', ...report.queries.map((query) => `- ${query}`),
    '', '## Recurring topics', ...report.themes.map((item) => `- ${item.term} [${item.references.join(', ')}]`),
    '', '## Evidence excerpts', ...report.observations.map((item) => `- ${item.text} [${item.references.join(', ')}]`),
    '', '## Sources', ...report.sources.map((source) => `- [${source.id}] ${source.title} — ${source.url}`),
    '', '## Limitations', ...report.limitations.map((limitation) => `- ${limitation}`)];
  return lines.join('\n');
}

function renderResearch(report) {
  const body = element('div');
  const switcher = element('div', undefined, 'switcher');
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'Report view');
  const summaryButton = button('Findings', renderFindings);
  const sourcesButton = button(`Sources (${report.sources.length})`, () => renderSources());
  switcher.append(summaryButton, sourcesButton);

  function setView(isSources) {
    summaryButton.setAttribute('aria-pressed', String(!isSources));
    sourcesButton.setAttribute('aria-pressed', String(isSources));
    body.replaceChildren();
  }

  function referenced(text, refs) {
    const item = element('span', `${text} `);
    for (const ref of refs) {
      const citation = button(`[${ref}]`, () => renderSources(ref), 'ref');
      citation.setAttribute('aria-label', `Show source ${ref}`);
      item.append(citation);
    }
    return item;
  }

  function renderFindings() {
    setView(false);
    if (report.themes.length) {
      body.append(element('h3', 'Recurring topics'), list(report.themes.map((theme) => referenced(theme.term, theme.references))));
    }
    if (report.observations.length) {
      body.append(element('h3', 'Evidence excerpts'), list(report.observations.map((item) => referenced(item.text, item.references))));
    } else {
      body.append(element('p', 'No evidence excerpts were returned.', 'muted'));
    }
    const notes = element('details', undefined, 'record');
    notes.append(element('summary', 'Search queries and limitations'), list(report.queries), list(report.limitations));
    body.append(notes);
  }

  function renderSources(focusId) {
    setView(true);
    if (!report.sources.length) body.append(element('p', 'No matching sources were returned.', 'muted'));
    for (const source of report.sources) {
      const record = element('article', undefined, 'record');
      const link = element('a', `[${source.id}] ${source.title}`, 'source-name');
      Object.assign(link, {href: source.url, target: '_blank', rel: 'noopener noreferrer'});
      record.append(link, element('p', `${source.provider} · ${source.detail}`, 'muted'));
      if (source.excerpt) record.append(element('blockquote', source.excerpt));
      body.append(record);
      if (source.id === focusId) link.focus();
    }
  }

  researchOutput.replaceChildren(resultTitle('Research report', report.question,
    button('Download report', () => download('research-report.md', researchMarkdown(report)))),
  switcher, body);
  renderFindings();
}

handle(byId('research-form'), researchOutput, 'Searching public sources…', async (data) => {
  const report = await api('/api/research', {question: data.get('question')});
  renderResearch(report);
});

const recruitingOutput = byId('recruiting-output');
function candidateDetails(candidate, total) {
  const card = element('article', undefined, 'record');
  const coverage = element('progress', undefined, 'score');
  Object.assign(coverage, {max: total, value: candidate.matched});
  coverage.setAttribute('aria-label', `${candidate.profile.name} resume evidence coverage`);
  card.append(resultTitle(candidate.profile.name, candidate.profile.headline,
    element('span', `${candidate.matched} / ${total} mentioned`, 'metric')), coverage);
  const details = element('details');
  details.append(element('summary', 'Review resume evidence'), element('p', candidate.summary));
  for (const key of ['email', 'skills', 'experience', 'education']) {
    if (candidate.profile[key]) details.append(element('p', candidate.profile[key]));
  }
  const matches = candidate.matches.map((match) => {
    const item = element('div');
    item.append(element('strong', match.criterion));
    if (match.evidence) {
      item.append(element('blockquote', match.evidence.excerpt),
        element('small', `Extracted line ${match.evidence.line}`));
    } else item.append(' — no evidence found');
    return item;
  });
  details.append(list(matches));
  card.append(details, element('p', candidate.next_action, 'muted'));
  return card;
}

function renderCandidates(report) {
  const results = element('div');
  const selection = element('select');
  selection.id = 'candidate-filter';
  for (const [value, text] of [['all', 'All candidates'], ['complete', 'All criteria mentioned'], ['gaps', 'Evidence gaps']]) {
    const option = element('option', text);
    option.value = value;
    selection.append(option);
  }
  const label = element('label', 'Show');
  label.htmlFor = selection.id;
  const toolbar = element('div', undefined, 'filter');
  toolbar.append(label, selection);
  const refresh = () => {
    const total = report.criteria.length;
    const visible = report.candidates.filter((candidate) => selection.value === 'all'
      || (selection.value === 'complete' ? candidate.matched === total : candidate.matched < total));
    results.replaceChildren(...visible.map((candidate) => candidateDetails(candidate, total)));
    if (!visible.length) results.append(element('p', 'No candidates match this filter.', 'muted'));
    announce(`Showing ${visible.length} of ${report.candidates.length} candidates.`);
  };
  selection.addEventListener('change', refresh);
  recruitingOutput.replaceChildren(resultTitle('Candidate evaluations', report.method,
    element('span', `${report.candidates.length} evaluated`, 'metric')), toolbar, results);
  refresh();
}

handle(byId('recruiting-form'), recruitingOutput, 'Reviewing resumes…', async (data) => {
  data.set('include_demo', String(byId('include_demo').checked));
  if (!byId('file').files.length) data.delete('file');
  renderCandidates(await api('/api/recruiting', data));
});

const ops = byId('operations-output');
const runPath = (id) => `/api/operations/${encodeURIComponent(id)}`;
const statusLabels = {awaiting_scope_review: 'Scope approval required', awaiting_plan_review: 'Plan approval required', approved: 'Plan approved', rejected: 'Run rejected', running: 'Run in progress'};

function renderScope(parent, scope) {
  parent.append(element('h3', 'Success measure'), element('p', scope.success_measure),
    element('h3', 'Delegated work'), list([
      ...scope.research_questions, `Analysis — ${scope.analysis_assignment}`, `Execution — ${scope.execution_assignment}`
    ]));
}

function renderPlan(parent, details, actions) {
  parent.append(element('h3', 'Recommendations'));
  for (const item of details.analysis.recommendations) {
    parent.append(element('strong', item.title), element('p', item.rationale), element('p', `Trade-off — ${item.tradeoff}`));
    if (item.evidence_ids.length) parent.append(element('p', `Evidence — ${item.evidence_ids.join(', ')}`, 'muted'));
  }
  parent.append(element('h3', 'Actions'), list(actions.map((action) => {
    const item = element('div');
    item.append(element('strong', action.task), element('p', `${action.owner} · ${action.target}`),
      element('p', `Done when — ${action.done_when}`));
    if (action.depends_on.length) item.append(element('p', `Depends on ${action.depends_on.join(', ')}`, 'muted'));
    return item;
  }), true));
  parent.append(element('h3', 'Risks and open questions'), list([...details.analysis.risks, ...details.research.open_questions]));
  if (details.evidence.length) {
    parent.append(element('h3', 'Evidence'), list(details.evidence.map((item) => (
      `[${item.id}] ${item.source}, line ${item.line} — ${item.excerpt}`
    ))));
  }
}

function reviewForm(run) {
  const form = element('form', undefined, 'record');
  const reviewer = element('input');
  Object.assign(reviewer, {id: 'reviewer', name: 'reviewer', required: true, maxLength: 100});
  const label = element('label', 'Reviewer');
  label.htmlFor = reviewer.id;
  const note = element('textarea');
  Object.assign(note, {id: 'review-note', name: 'note', rows: 2, maxLength: 1000});
  const noteLabel = element('label', 'Review note (optional)');
  noteLabel.htmlFor = note.id;
  const controls = element('div', undefined, 'controls');
  form.append(element('h3', `Review the ${run.review.stage}`));
  for (const decision of ['approve', 'reject']) {
    const button = element('button', `${decision[0].toUpperCase()}${decision.slice(1)} ${run.review.stage}`, decision === 'reject' ? 'secondary' : undefined);
    Object.assign(button, {type: 'submit', value: decision});
    controls.append(button);
  }
  const reviewStatus = element('div');
  form.append(label, reviewer, noteLabel, note, controls, reviewStatus);
  handle(form, reviewStatus, 'Saving review…', async (data, submitter) => {
    if (!submitter) throw new Error('Choose an approval decision.');
    renderRun(await api(`${runPath(run.run_id)}/review`, {
      stage: run.review.stage, decision: submitter.value, reviewer: data.get('reviewer'), note: data.get('note')
    }));
    ops.querySelector('h3')?.focus();
  }, ops);
  return form;
}

function runTimeline(run) {
  const timeline = element('ol', undefined, 'timeline');
  timeline.setAttribute('aria-label', 'Run progress');
  for (const [stage, label] of [['scope', 'Scope review'], ['plan', 'Plan review'], ['complete', 'Final plan']]) {
    const review = run.reviews.find((entry) => entry.stage === stage);
    const step = element('li', label);
    if (review) {
      step.dataset.state = review.decision === 'approve' ? 'done' : 'rejected';
      step.textContent = `${label} · ${review.decision === 'approve' ? 'Approved' : 'Rejected'}`;
    }
    if (run.review?.stage === stage || (stage === 'complete' && run.plan)) step.setAttribute('aria-current', 'step');
    timeline.append(step);
  }
  return timeline;
}

async function copyRunId(runId) {
  try {
    await navigator.clipboard.writeText(runId);
    announce('Run ID copied.');
  } catch {
    byId('run_id').focus();
    byId('run_id').select();
    announce('Run ID selected. Use your copy shortcut.');
  }
}

function renderRun(run) {
  byId('run_id').value = run.run_id;
  const header = resultTitle(statusLabels[run.status] || run.status, run.objective,
    button('Copy run ID', () => copyRunId(run.run_id)));
  header.querySelector('h3').tabIndex = -1;
  ops.replaceChildren(header, element('p', `Run ${run.run_id}`, 'run-id'), runTimeline(run));
  if (run.review?.stage === 'scope') renderScope(ops, run.review.content);
  if (run.review?.stage === 'plan') renderPlan(ops, run.review.content, run.review.content.draft.actions);
  if (run.plan) {
    renderScope(ops, run.plan.scope);
    renderPlan(ops, run.plan, run.plan.actions);
    ops.append(button('Download approved plan', () => download('approved-plan.json', JSON.stringify(run.plan, null, 2))));
  }
  if (run.review) ops.append(reviewForm(run));
  if (run.reviews.length) {
    ops.append(element('h3', 'Review history'), list(run.reviews.map((review) => (
      `${review.stage} · ${review.decision} · ${review.reviewer}${review.note ? ` · ${review.note}` : ''}`
    ))));
  }
  const trace = element('details', undefined, 'record');
  const entries = run.trace.map((item) => {
    const entry = element('div');
    entry.append(element('strong', item.actor), element('p', item.detail),
      element('small', new Date(item.at).toLocaleString()));
    return entry;
  });
  const traceList = list(entries);
  traceList.className = 'events';
  trace.append(element('summary', `Execution trace · ${run.trace.length} events`), traceList);
  const messages = element('details');
  messages.append(element('summary', `Agent messages · ${run.messages.length} handoffs and assignments`),
    element('pre', JSON.stringify(run.messages, null, 2)));
  ops.append(trace, messages);
}

handle(byId('operations-form'), ops, 'Delegating the objective…', async (data) => {
  const sources = ['brief', 'brief2'].map((key, index) => ({name: `Brief ${index + 1}`, text: data.get(key).trim()}))
    .filter((source) => source.text);
  renderRun(await api('/api/operations', {objective: data.get('objective'), sources}));
});
handle(byId('resume-form'), ops, 'Opening the saved run…', async (data) => {
  renderRun(await api(runPath(data.get('run_id').trim())));
});
