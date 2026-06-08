import { randomUUID } from "node:crypto";
import type { SearchableTaskChunk } from "../indexing/types.js";
import type { AiPatchProposal, PatchProposalPreview } from "./types.js";

export interface StoredProposal {
  id: string;
  createdAt: number;
  expiresAt: number;
  workNote: string;
  proposal: AiPatchProposal;
  retrievedTasks: SearchableTaskChunk[];
  sources: SearchableTaskChunk[];
  evidenceUsedByModel: SearchableTaskChunk[];
  planHash: string;
  applied: boolean;
}

export interface ProposalStoreOptions {
  ttlMs?: number;
  now?: () => number;
}

export class ProposalStore {
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly proposals = new Map<string, StoredProposal>();

  constructor(options: ProposalStoreOptions = {}) {
    this.ttlMs = options.ttlMs ?? 15 * 60 * 1000;
    this.now = options.now ?? Date.now;
  }

  create(input: {
    workNote: string;
    preview: PatchProposalPreview;
    planHash: string;
  }): StoredProposal {
    if (!input.preview.proposal) {
      throw new Error("Cannot store an empty proposal preview");
    }

    const createdAt = this.now();
    const stored: StoredProposal = {
      id: randomUUID(),
      createdAt,
      expiresAt: createdAt + this.ttlMs,
      workNote: input.workNote,
      proposal: input.preview.proposal,
      retrievedTasks: input.preview.retrievedTasks,
      sources: input.preview.sources,
      evidenceUsedByModel: input.preview.evidenceUsedByModel,
      planHash: input.planHash,
      applied: false
    };

    this.proposals.set(stored.id, stored);
    return stored;
  }

  get(id: string): StoredProposal {
    const stored = this.proposals.get(id);
    if (!stored) {
      throw new Error("Unknown proposalId. Generate a new preview.");
    }

    if (stored.expiresAt <= this.now()) {
      this.proposals.delete(id);
      throw new Error("Proposal expired. Generate a new preview.");
    }

    if (stored.applied) {
      throw new Error("Proposal has already been applied. Generate a new preview.");
    }

    return stored;
  }

  markApplied(id: string): void {
    const stored = this.proposals.get(id);
    if (stored) {
      stored.applied = true;
    }
  }
}
