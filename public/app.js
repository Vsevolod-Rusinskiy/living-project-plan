const state = {
  previewTasks: []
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
  previewList: document.querySelector("#preview-list")
};

elements.refreshButton.addEventListener("click", () => loadPlan());
elements.previewButton.addEventListener("click", () => previewArchive());
elements.applyButton.addEventListener("click", () => applyArchive());
elements.cancelButton.addEventListener("click", clearPreview);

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
  const card = document.createElement("article");
  card.className = "section-card";

  const header = document.createElement("div");
  header.className = "section-title-row";

  const title = document.createElement(`h${Math.min(section.level + 1, 3)}`);
  title.textContent = section.title;

  const meta = document.createElement("div");
  meta.className = "section-meta";
  meta.append(`${section.progressPercent}%`, progressBarSpan(section.progressBar));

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
  item.className = `task ${task.status}`;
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

  meta.append(status, `${task.progressPercent}%`, progressBarSpan(task.progressBar), line);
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

function progressBarSpan(value) {
  const span = document.createElement("span");
  span.className = "progress-bar";
  span.textContent = value;
  return span;
}

function readKeepRecent() {
  const value = Number(elements.keepRecent.value);
  return Number.isInteger(value) && value >= 0 ? value : 3;
}

function setMessage(message) {
  elements.archiveMessage.textContent = message;
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }

  return payload;
}

