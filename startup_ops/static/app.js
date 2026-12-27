const byId = (id) => document.getElementById(id);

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

function handle(form, output, pending, callback) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const buttons = Array.from(form.querySelectorAll('button'));
    buttons.forEach((button) => { button.disabled = true; });
    const status = element('p', pending, 'status');
    output.replaceChildren(status);
    try {
      await callback(data, event.submitter);
    } catch (error) {
      status.className = 'error';
      status.textContent = error.message;
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
}

const examples = {
  research: {question: 'How does customer onboarding affect product adoption?'},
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
  });
}

const tabs = Array.from(document.querySelectorAll('[data-tab]'));
function showTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    byId(tab.dataset.tab).hidden = !selected;
    if (selected) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
}
for (const tab of tabs) tab.addEventListener('click', () => {
  showTab(tab.dataset.tab);
  history.replaceState(null, '', `#${tab.dataset.tab}`);
});
const route = location.hash.slice(1);
if (tabs.some((tab) => tab.dataset.tab === route)) showTab(route);

const researchOutput = byId('research-output');
handle(byId('research-form'), researchOutput, 'Searching public sources…', async (data) => {
  const report = await api('/api/research', {question: data.get('question')});
  researchOutput.replaceChildren(element('h2', 'Research report'), element('p', report.question));
  researchOutput.append(element('p', `Queries: ${report.queries.join(' · ')}`, 'muted'));
  if (report.themes.length) {
    researchOutput.append(element('h3', 'Recurring topics'), list(report.themes.map((theme) => (
      `${theme.term} [${theme.references.join(', ')}]`
    ))));
  }
  if (report.observations.length) {
    researchOutput.append(element('h3', 'Evidence excerpts'), list(report.observations.map((item) => (
      `${item.text} [${item.references.join(', ')}]`
    ))));
  }
  if (report.sources.length) {
    const citations = report.sources.map((source) => {
      const link = element('a', source.title);
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const item = element('span');
      item.append(link, element('small', ` · ${source.provider} · ${source.detail}`));
      return item;
    });
    researchOutput.append(element('h3', 'Sources'), list(citations, true));
  }
  researchOutput.append(element('h3', 'Limitations'), list(report.limitations));
});

const recruitingOutput = byId('recruiting-output');
handle(byId('recruiting-form'), recruitingOutput, 'Reviewing resumes…', async (data) => {
  data.set('include_demo', String(byId('include_demo').checked));
  if (!byId('file').files.length) data.delete('file');
  const report = await api('/api/recruiting', data);
  recruitingOutput.replaceChildren(element('h2', 'Candidate evaluations'), element('p', report.method, 'muted'));
  for (const candidate of report.candidates) {
    const card = element('section', undefined, 'record');
    card.append(element('h3', candidate.profile.name), element('p', candidate.profile.headline, 'muted'),
      element('p', `${candidate.matched} of ${report.criteria.length} criteria mentioned. ${candidate.summary}`));
    for (const key of ['email', 'skills', 'experience', 'education']) {
      if (candidate.profile[key]) card.append(element('p', candidate.profile[key]));
    }
    const matches = candidate.matches.map((match) => {
      const item = element('span');
      item.append(element('strong', match.criterion));
      if (match.evidence) item.append(element('blockquote', match.evidence.excerpt));
      else item.append(' — no evidence found');
      return item;
    });
    card.append(list(matches), element('p', candidate.next_action, 'status'));
    recruitingOutput.append(card);
  }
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
  for (const decision of ['approve', 'reject']) {
    const button = element('button', `${decision[0].toUpperCase()}${decision.slice(1)} ${run.review.stage}`, decision === 'reject' ? 'secondary' : undefined);
    Object.assign(button, {type: 'submit', value: decision});
    controls.append(button);
  }
  const reviewStatus = element('div');
  form.append(label, reviewer, noteLabel, note, controls, reviewStatus);
  handle(form, reviewStatus, 'Saving review…', async (data, submitter) => {
    renderRun(await api(`${runPath(run.run_id)}/review`, {
      stage: run.review.stage, decision: submitter.value, reviewer: data.get('reviewer'), note: data.get('note')
    }));
  });
  return form;
}

function renderRun(run) {
  byId('run_id').value = run.run_id;
  ops.replaceChildren(element('h2', statusLabels[run.status] || run.status), element('p', run.objective),
    element('p', `Run ${run.run_id}`, 'run-id'));
  if (run.review?.stage === 'scope') renderScope(ops, run.review.content);
  if (run.review?.stage === 'plan') renderPlan(ops, run.review.content, run.review.content.draft.actions);
  if (run.plan) {
    renderScope(ops, run.plan.scope);
    renderPlan(ops, run.plan, run.plan.actions);
  }
  if (run.review) ops.append(reviewForm(run));
  if (run.reviews.length) {
    ops.append(element('h3', 'Review history'), list(run.reviews.map((review) => (
      `${review.stage} · ${review.decision} · ${review.reviewer}${review.note ? ` · ${review.note}` : ''}`
    ))));
  }
  const trace = element('details', undefined, 'record');
  trace.append(element('summary', `Execution trace · ${run.trace.length} events`), list(run.trace.map((item) => (
    `${item.at} · ${item.actor} · ${item.detail}`
  ))));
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
