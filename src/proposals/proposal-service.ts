import type { EmbeddingProvider } from "../embeddings.js";
import type { SearchableTaskChunk, TaskChunkSearchRepository } from "../indexing/types.js";
import { searchRelatedTasks } from "../search/search-service.js";
import type { AiPatchProposal, PatchProposalPreview, ProposalLlmProvider } from "./types.js";

export interface CreatePatchProposalInput {
  workNote: string;
  topK?: number;
  minSimilarity?: number;
  embeddingProvider: EmbeddingProvider;
  searchRepository: TaskChunkSearchRepository;
  llmProvider: ProposalLlmProvider;
}

export async function createPatchProposal(input: CreatePatchProposalInput): Promise<PatchProposalPreview> {
  const workNote = input.workNote.trim();
  if (!workNote) {
    throw new Error("workNote is required");
  }

  const topK = input.topK ?? 5;
  const minSimilarity = input.minSimilarity ?? 0.3;
  const retrieval = await searchRelatedTasks({
    query: workNote,
    topK,
    minSimilarity,
    embeddingProvider: input.embeddingProvider,
    repository: input.searchRepository
  });
  const warnings: string[] = [];

  if (retrieval.results.length === 0) {
    return {
      proposal: null,
      retrievedTasks: [],
      sources: [],
      evidenceUsedByModel: [],
      topK,
      minSimilarity,
      message: "No sufficiently relevant tasks found.",
      warnings: ["No sufficiently relevant tasks found."],
      embeddingProvider: retrieval.provider,
      embeddingModel: retrieval.model,
      embeddingDimensions: retrieval.dimensions,
      llmProvider: input.llmProvider.name,
      llmModel: input.llmProvider.model
    };
  }

  let proposal = await input.llmProvider.generateProposal({
    workNote,
    retrievedTasks: retrieval.results
  });
  proposal = validateProposalReferences(proposal, retrieval.results);
  proposal = calibrateProposalFromWorkNote(workNote, proposal, retrieval.results);

  return {
    proposal,
    retrievedTasks: retrieval.results,
    sources: retrieval.results,
    evidenceUsedByModel: retrieval.results.filter((task) => proposal.sourceChunkIds.includes(task.id)),
    topK,
    minSimilarity,
    message: "Proposal preview generated. Preview only. No Markdown files changed.",
    warnings,
    embeddingProvider: retrieval.provider,
    embeddingModel: retrieval.model,
    embeddingDimensions: retrieval.dimensions,
    llmProvider: input.llmProvider.name,
    llmModel: input.llmProvider.model
  };
}

function calibrateProposalFromWorkNote(
  workNote: string,
  proposal: AiPatchProposal,
  retrievedTasks: SearchableTaskChunk[]
): AiPatchProposal {
  const completeIds = new Set(proposal.completeTaskIds);
  const keepOpenIds = new Set(proposal.keepOpenTaskIds);
  const normalizedNote = normalizeText(workNote);

  for (const task of retrievedTasks) {
    const taskIntent = taskIntentText(task.taskText);
    if (!taskIntent) {
      continue;
    }

    const hasCompletedEvidence = hasExplicitCompletedEvidence(normalizedNote, taskIntent);
    const hasPendingEvidence = hasExplicitPendingEvidence(workNote, taskIntent);

    if (hasCompletedEvidence && !hasPendingEvidence) {
      completeIds.add(task.id);
      keepOpenIds.delete(task.id);
      continue;
    }

    if (hasPendingEvidence || (!completeIds.has(task.id) && !keepOpenIds.has(task.id))) {
      keepOpenIds.add(task.id);
      completeIds.delete(task.id);
    }
  }

  return {
    ...proposal,
    completeTaskIds: Array.from(completeIds),
    keepOpenTaskIds: Array.from(keepOpenIds)
  };
}

function hasExplicitCompletedEvidence(note: string, taskIntent: string): boolean {
  return intentMatches(note, taskIntent) && completedKeywords.some((keyword) => note.includes(`${keyword} ${taskIntent}`));
}

function hasExplicitPendingEvidence(note: string, taskIntent: string): boolean {
  return splitClauses(note).some((clause) =>
    intentMatches(clause, taskIntent) && pendingPatterns.some((pattern) => clause.includes(pattern))
  );
}

function taskIntentText(taskText: string): string {
  return normalizeText(taskText)
    .replace(/^(add|create|implement|build|connect|validate|require|handle|fix)\s+/, "")
    .replace(/\s+(later|flow)$/g, "")
    .trim();
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitClauses(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[.!?;\n]+/g)
    .map(normalizeText)
    .filter(Boolean);
}

function intentMatches(note: string, taskIntent: string): boolean {
  if (note.includes(taskIntent)) {
    return true;
  }

  const noteTokens = new Set(toMeaningfulTokens(note));
  const intentTokens = toMeaningfulTokens(taskIntent);
  if (intentTokens.length === 0) {
    return false;
  }

  const overlap = intentTokens.filter((token) => noteTokens.has(token)).length;
  return overlap >= Math.min(2, intentTokens.length);
}

function toMeaningfulTokens(value: string): string[] {
  return normalizeText(value)
    .split(" ")
    .map((token) => token.replace(/s$/i, ""))
    .filter((token) => token.length > 2 && !genericIntentTokens.has(token));
}

const genericIntentTokens = new Set(["task", "later", "flow"]);

const completedKeywords = [
  "implemented",
  "completed",
  "fixed",
  "added",
  "connected",
  "finished",
  "реализовали",
  "сделали",
  "исправили",
  "добавили",
  "подключили"
];

const pendingPatterns = [
  "not implemented yet",
  "still pending",
  "not done",
  "пока не сделали",
  "ещё не реализовано",
  "еще не реализовано"
];

function validateProposalReferences(proposal: AiPatchProposal, retrievedTasks: SearchableTaskChunk[]): AiPatchProposal {
  const validIds = new Set(retrievedTasks.map((task) => task.id));
  validateKnownIds(proposal.completeTaskIds, validIds, "completeTaskIds");
  validateKnownIds(proposal.keepOpenTaskIds, validIds, "keepOpenTaskIds");
  validateKnownIds(proposal.sourceChunkIds, validIds, "sourceChunkIds");

  for (const [index, task] of proposal.createTasks.entries()) {
    if (!task.text.trim()) {
      throw new Error(`createTasks[${index}].text must not be empty`);
    }

    if (task.parentTaskId !== null && !validIds.has(task.parentTaskId)) {
      throw new Error(`createTasks[${index}].parentTaskId references unknown retrieved chunk id: ${task.parentTaskId}`);
    }
  }

  return proposal;
}

function validateKnownIds(values: string[], validIds: Set<string>, fieldName: string): void {
  for (const value of values) {
    if (!validIds.has(value)) {
      throw new Error(`${fieldName} references unknown retrieved chunk id: ${value}`);
    }
  }
}
