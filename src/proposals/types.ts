import type { SearchableTaskChunk } from "../indexing/types.js";

export type ProposalConfidence = "low" | "medium" | "high";

export interface AiCreateTaskProposal {
  sectionTitle: string;
  parentTaskId: string | null;
  text: string;
  reason: string;
}

export interface AiPatchProposal {
  summary: string;
  completeTaskIds: string[];
  keepOpenTaskIds: string[];
  createTasks: AiCreateTaskProposal[];
  confidence: ProposalConfidence;
  warnings: string[];
  sourceChunkIds: string[];
}

export interface ProposalLlmInput {
  workNote: string;
  retrievedTasks: SearchableTaskChunk[];
}

export interface ProposalLlmProvider {
  readonly name: string;
  readonly model: string;
  generateProposal(input: ProposalLlmInput): Promise<AiPatchProposal>;
}

export interface PatchProposalPreview {
  proposalId?: string;
  proposal: AiPatchProposal | null;
  retrievedTasks: SearchableTaskChunk[];
  sources: SearchableTaskChunk[];
  evidenceUsedByModel: SearchableTaskChunk[];
  topK: number;
  minSimilarity: number;
  message: string;
  warnings: string[];
  embeddingProvider: string;
  embeddingModel: string;
  embeddingDimensions: number;
  llmProvider: string;
  llmModel: string;
}
