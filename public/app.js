const state = {
  previewTasks: [],
  proposalPreview: null
};

const elements = {
  projectTitle: document.querySelector("#project-title"),
  projectProgress: document.querySelector("#project-progress"),
  projectProgressBar: document.querySelector("#project-progress-bar"),
  archiveCount: document.querySelector("#archive-count"),
  sections: document.querySelector("#sections"),
  keepRecent: document.querySelector("#keep-recent"),
  previewButton: document.querySelector("#preview-button"),
  applyButton: document.querySelector("#apply-button"),
  cancelButton: document.querySelector("#cancel-button"),
  refreshButton: document.querySelector("#refresh-button"),
  archiveMessage: document.querySelector("#archive-message"),
  previewList: document.querySelector("#preview-list"),
  indexButton: document.querySelector("#index-button"),
  indexSummary: document.querySelector("#index-summary"),
  indexMessage: document.querySelector("#index-message"),
  searchQuery: document.querySelector("#search-query"),
  searchTopK: document.querySelector("#search-top-k"),
  searchMinSimilarity: document.querySelector("#search-min-similarity"),
  searchButton: document.querySelector("#search-button"),
  searchMessage: document.querySelector("#search-message"),
  searchResults: document.querySelector("#search-results"),
  proposalNote: document.querySelector("#proposal-note"),
  proposalTopK: document.querySelector("#proposal-top-k"),
  proposalMinSimilarity: document.querySelector("#proposal-min-similarity"),
  proposalButton: document.querySelector("#proposal-button"),
  proposalMessage: document.querySelector("#proposal-message"),
  proposalOutput: document.querySelector("#proposal-output"),
  proposalRetrieved: document.querySelector("#proposal-retrieved"),
  proposalThreshold: document.querySelector("#proposal-threshold"),
  proposalSummary: document.querySelector("#proposal-summary"),
  proposalComplete: document.querySelector("#proposal-complete"),
  proposalKeepOpen: document.querySelector("#proposal-keep-open"),
  proposalCreate: document.querySelector("#proposal-create"),
  proposalConfidence: document.querySelector("#proposal-confidence"),
  proposalWarnings: document.querySelector("#proposal-warnings"),
  proposalSources: document.querySelector("#proposal-sources"),
  proposalModelSources: document.querySelector("#proposal-model-sources"),
  proposalApplyButton: document.querySelector("#proposal-apply-button"),
  proposalClearButton: document.querySelector("#proposal-clear-button")
};

elements.refreshButton.addEventListener("click", () => loadPlan());
elements.previewButton.addEventListener("click", () => previewArchive());
elements.applyButton.addEventListener("click", () => applyArchive());
elements.cancelButton.addEventListener("click", clearPreview);
elements.indexButton.addEventListener("click", updateIndex);
elements.searchButton.addEventListener("click", searchRelatedTasks);
elements.proposalButton.addEventListener("click", generateProposalPreview);
elements.proposalApplyButton.addEventListener("click", applyProposal);
elements.proposalClearButton.addEventListener("click", clearProposal);

await loadPlan();

async function loadPlan() {
  setMessage("Loading project plan...");
  const plan = await requestJson("/api/plan");

  elements.projectTitle.textContent = plan.projectTitle;
  elements.projectProgress.textContent = `${plan.progressPercent}%`;
  elements.projectProgressBar.textContent = plan.progressBar;
  elements.archiveCount.textContent = String(plan.archivedCompletedTaskCount);
  elements.sections.replaceChildren(...plan.sections.map(renderSection));
  setMessage("");
}

async function previewArchive() {
  const keepRecent = readKeepRecent();
  setMessage("Preparing preview...");
  const result = await requestJson("/api/archive/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keepRecent })
  });

  state.previewTasks = result.archivedTasks;
  renderPreview(result);
  elements.applyButton.disabled = result.movedTasks === 0;
  elements.cancelButton.disabled = false;
}

async function applyArchive() {
  const keepRecent = readKeepRecent();
  setMessage("Applying archive...");
  const result = await requestJson("/api/archive/apply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keepRecent })
  });

  renderPreview(result);
  elements.applyButton.disabled = true;
  elements.cancelButton.disabled = true;
  await loadPlan();
  setMessage(result.message);
}

function renderSection(section) {
  const card = document.createElement("details");
  card.className = `section-card${section.progressPercent === 100 ? " section-complete" : ""}`;
  card.open = true;

  const header = document.createElement("summary");
  header.className = "section-title-row";

  const title = document.createElement("span");
  title.className = "section-title";
  title.textContent = section.title;

  const meta = document.createElement("div");
  meta.className = "section-meta";
  meta.append(
    `${section.progressPercent}%`,
    progressBarSpan(section.progressBar),
    secondaryMeta(`line ${section.lineStart}`)
  );

  header.append(title, meta);
  card.append(header);

  const list = document.createElement("div");
  list.className = "task-list";
  list.append(...section.tasks.map((task) => renderTask(task, 0)));
  list.append(...section.sections.map(renderSection));
  card.append(list);

  return card;
}

function renderTask(task, depth) {
  const item = document.createElement("div");
  const isParent = task.tasks.length > 0;
  item.className = `task ${task.status}${isParent ? " parent-task" : " leaf-task"}`;
  item.style.marginLeft = `${Math.min(depth * 18, 72)}px`;

  const row = document.createElement("div");
  row.className = "task-row";

  const title = document.createElement("span");
  title.className = "task-title";
  title.textContent = task.title;

  const meta = document.createElement("div");
  meta.className = "task-meta";

  const status = document.createElement("span");
  status.className = `status-pill status-${task.status}`;
  status.textContent = task.status;

  const line = document.createElement("span");
  line.className = "line-number";
  line.textContent = `line ${task.lineStart}`;

  meta.append(status, line);
  if (isParent) {
    meta.append(`${task.progressPercent}%`, progressBarSpan(task.progressBar));
  }
  row.append(title, meta);
  item.append(row);

  for (const child of task.tasks) {
    item.append(renderTask(child, depth + 1));
  }

  return item;
}

function renderPreview(result) {
  elements.previewList.replaceChildren(...result.archivedTasks.map((task) => {
    const item = document.createElement("li");
    item.textContent = `${task.sectionTitle}: ${task.title}`;
    return item;
  }));

  if (result.archivedTasks.length === 0) {
    elements.previewList.replaceChildren();
  }

  setMessage(result.message);
}

function clearPreview() {
  state.previewTasks = [];
  elements.previewList.replaceChildren();
  elements.applyButton.disabled = true;
  elements.cancelButton.disabled = true;
  setMessage("Preview cancelled.");
}

async function updateIndex() {
  elements.indexButton.disabled = true;
  elements.indexMessage.textContent = "Updating index...";

  try {
    const summary = await requestJson("/api/index", { method: "POST" });
    const values = [
      summary.indexed,
      summary.updated,
      summary.removed,
      summary.unchanged,
      summary.provider,
      summary.model,
      summary.dimensions
    ];
    elements.indexSummary.querySelectorAll("dd").forEach((node, index) => {
      node.textContent = String(values[index] ?? "-");
    });
    elements.indexMessage.textContent = "Index complete.";
  } catch (error) {
    elements.indexMessage.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    elements.indexButton.disabled = false;
  }
}

async function searchRelatedTasks() {
  const query = elements.searchQuery.value.trim();
  if (!query) {
    elements.searchMessage.textContent = "Enter a query first.";
    elements.searchResults.replaceChildren();
    return;
  }

  elements.searchButton.disabled = true;
  elements.searchMessage.textContent = "Searching related tasks...";
  elements.searchResults.replaceChildren();

  try {
    const result = await requestJson("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        topK: readPositiveInteger(elements.searchTopK.value, 5),
        minSimilarity: readNumber(elements.searchMinSimilarity.value, 0)
      })
    });

    if (result.results.length === 0) {
      elements.searchMessage.textContent = "No related tasks found.";
      return;
    }

    elements.searchResults.replaceChildren(...result.results.map(renderSearchResult));
    elements.searchMessage.textContent = `${result.results.length} related task(s) found.`;
  } catch (error) {
    elements.searchMessage.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    elements.searchButton.disabled = false;
  }
}

async function generateProposalPreview() {
  const workNote = elements.proposalNote.value.trim();
  if (!workNote) {
    elements.proposalMessage.textContent = "Enter a work note first.";
    elements.proposalOutput.hidden = true;
    return;
  }

  elements.proposalButton.disabled = true;
  elements.proposalMessage.textContent = "Generating proposal preview...";
  elements.proposalOutput.hidden = true;

  try {
    const result = await requestJson("/api/proposals/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workNote,
        topK: readPositiveInteger(elements.proposalTopK.value, 5),
        minSimilarity: readNumber(elements.proposalMinSimilarity.value, 0.3)
      })
    });

    renderProposal(result);
    elements.proposalMessage.textContent = result.message;
  } catch (error) {
    elements.proposalMessage.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    elements.proposalButton.disabled = false;
  }
}

function renderProposal(result) {
  state.proposalPreview = result.proposal ? result : null;
  const tasksById = new Map(result.retrievedTasks.map((task) => [task.id, task]));
  elements.proposalThreshold.textContent = `Top K ${result.topK}; min similarity ${result.minSimilarity}`;
  elements.proposalRetrieved.replaceChildren(...result.retrievedTasks.map(renderSearchResult));

  if (!result.proposal) {
    elements.proposalSummary.textContent = "No proposal generated.";
    elements.proposalComplete.replaceChildren(emptyListItem("none"));
    elements.proposalKeepOpen.replaceChildren(emptyListItem("none"));
    elements.proposalCreate.replaceChildren(emptyListItem("none"));
    elements.proposalConfidence.textContent = "none";
    elements.proposalWarnings.replaceChildren(...result.warnings.map((warning) => listItem(warning)));
    elements.proposalSources.replaceChildren();
    elements.proposalModelSources.replaceChildren();
    elements.proposalApplyButton.disabled = true;
    elements.proposalOutput.hidden = false;
    return;
  }

  elements.proposalSummary.textContent = result.proposal.summary;
  elements.proposalComplete.replaceChildren(...renderSelectableTaskIdList(result.proposal.completeTaskIds, tasksById, "complete-task"));
  elements.proposalKeepOpen.replaceChildren(...renderTaskIdList(result.proposal.keepOpenTaskIds, tasksById));
  elements.proposalCreate.replaceChildren(...renderSelectableCreateTasks(result.proposal.createTasks));
  elements.proposalConfidence.textContent = result.proposal.confidence;
  elements.proposalWarnings.replaceChildren(...renderTextList(result.proposal.warnings));
  elements.proposalSources.replaceChildren(...result.sources.map(renderSearchResult));
  elements.proposalModelSources.replaceChildren(...renderSourceList(result.evidenceUsedByModel));
  elements.proposalApplyButton.disabled = !result.proposalId;
  elements.proposalOutput.hidden = false;
}

async function applyProposal() {
  const preview = state.proposalPreview;
  if (!preview?.proposalId) {
    elements.proposalMessage.textContent = "Generate a proposal preview first.";
    return;
  }

  if (!confirm("Apply selected changes to PROJECT_PLAN.md?")) {
    return;
  }

  const selectedCompleteTaskIds = Array.from(document.querySelectorAll("input[data-proposal-complete-id]:checked"))
    .map((input) => input.dataset.proposalCompleteId);
  const selectedCreateTaskIndexes = Array.from(document.querySelectorAll("input[data-proposal-create-index]:checked"))
    .map((input) => Number(input.dataset.proposalCreateIndex));

  elements.proposalApplyButton.disabled = true;
  elements.proposalMessage.textContent = "Applying selected proposal changes...";

  try {
    const result = await requestJson("/api/proposals/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        proposalId: preview.proposalId,
        selectedCompleteTaskIds,
        selectedCreateTaskIndexes
      })
    });

    elements.proposalMessage.textContent = formatApplyResultMessage(result);
    clearProposalOutput();
    await loadPlan();
  } catch (error) {
    elements.proposalMessage.textContent = error instanceof Error ? error.message : String(error);
    elements.proposalApplyButton.disabled = false;
  }
}

function clearProposal() {
  state.proposalPreview = null;
  clearProposalOutput();
  elements.proposalMessage.textContent = "Proposal cleared.";
}

function clearProposalOutput() {
  elements.proposalOutput.hidden = true;
  elements.proposalRetrieved.replaceChildren();
  elements.proposalComplete.replaceChildren();
  elements.proposalKeepOpen.replaceChildren();
  elements.proposalCreate.replaceChildren();
  elements.proposalSources.replaceChildren();
  elements.proposalModelSources.replaceChildren();
}

function renderTaskIdList(ids, tasksById) {
  if (ids.length === 0) {
    return [emptyListItem("none")];
  }

  return ids.map((id) => {
    const task = tasksById.get(id);
    return listItem(task ? `${task.taskText} (${task.sourceFile}:${task.lineStart})` : id);
  });
}

function renderSelectableTaskIdList(ids, tasksById, name) {
  if (ids.length === 0) {
    return [emptyListItem("none")];
  }

  return ids.map((id) => {
    const task = tasksById.get(id);
    const item = document.createElement("li");
    const label = document.createElement("label");
    label.className = "proposal-choice";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.name = name;
    checkbox.dataset.proposalCompleteId = id;
    label.append(checkbox, task ? `${task.taskText} (${task.sourceFile}:${task.lineStart})` : id);
    item.append(label);
    return item;
  });
}

function renderCreateTasks(tasks) {
  if (tasks.length === 0) {
    return [emptyListItem("none")];
  }

  return tasks.map((task) => listItem(`${task.text} — ${task.reason}`));
}

function renderSelectableCreateTasks(tasks) {
  if (tasks.length === 0) {
    return [emptyListItem("none")];
  }

  return tasks.map((task, index) => {
    const item = document.createElement("li");
    const label = document.createElement("label");
    label.className = "proposal-choice";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = task.parentTaskId === null;
    checkbox.disabled = task.parentTaskId !== null;
    checkbox.dataset.proposalCreateIndex = String(index);
    const suffix = task.parentTaskId === null ? "" : " (nested create is not supported in Phase 6B)";
    label.append(checkbox, `${task.text} — ${task.reason}${suffix}`);
    item.append(label);
    return item;
  });
}

function renderTextList(values) {
  return values.length === 0 ? [emptyListItem("none")] : values.map(listItem);
}

function renderSourceList(values) {
  return values.length === 0 ? [emptyListItem("none")] : values.map(renderSearchResult);
}

function listItem(text) {
  const item = document.createElement("li");
  item.textContent = text;
  return item;
}

function emptyListItem(text) {
  const item = listItem(text);
  item.className = "muted";
  return item;
}

function renderSearchResult(result) {
  const item = document.createElement("li");

  const title = document.createElement("div");
  title.className = "search-result-title";
  title.textContent = result.taskText;

  const meta = document.createElement("div");
  meta.className = "search-result-meta";

  const status = document.createElement("span");
  status.className = `status-pill status-${result.completed ? "completed" : "open"}`;
  status.textContent = result.completed ? "completed" : "open";

  meta.append(
    status,
    `section: ${result.sectionTitle}`,
    `path: ${result.taskPath}`,
    `${result.sourceFile}:${result.lineStart}`,
    `similarity: ${Number(result.similarity).toFixed(4)}`
  );

  item.append(title, meta);
  return item;
}

function progressBarSpan(value) {
  const span = document.createElement("span");
  span.className = "progress-bar";
  span.textContent = value;
  return span;
}

function secondaryMeta(value) {
  const span = document.createElement("span");
  span.className = "line-number";
  span.textContent = value;
  return span;
}

function readKeepRecent() {
  const value = Number(elements.keepRecent.value);
  return Number.isInteger(value) && value >= 0 ? value : 3;
}

function readPositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function readNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function setMessage(message) {
  elements.archiveMessage.textContent = message;
}

function formatApplyResultMessage(result) {
  const parts = [result.message];
  if (result.appliedCompleteTasks?.length) {
    parts.push(`Completed: ${result.appliedCompleteTasks.map((task) => task.taskText).join(", ")}.`);
  }
  if (result.appliedCreateTasks?.length) {
    parts.push(`Created: ${result.appliedCreateTasks.map((task) => task.text).join(", ")}.`);
  }
  if (result.planBackupPath) {
    parts.push(`Backup: ${result.planBackupPath}`);
  }
  if (result.indexingSummary) {
    parts.push(`Index: ${result.indexingSummary.indexed} indexed, ${result.indexingSummary.updated} updated, ${result.indexingSummary.removed} removed, ${result.indexingSummary.unchanged} unchanged.`);
  }
  if (result.indexingWarning) {
    parts.push(result.indexingWarning);
  }
  return parts.join(" ");
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }

  return payload;
}
