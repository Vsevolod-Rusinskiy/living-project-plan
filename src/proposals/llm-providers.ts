import type { AppConfig } from "../config.js";
import type { SearchableTaskChunk } from "../indexing/types.js";
import { parseProposalJson, parseProposalJsonText, proposalJsonSchema } from "./schema.js";
import type { AiPatchProposal, ProposalLlmInput, ProposalLlmProvider } from "./types.js";

export class FakeProposalLlmProvider implements ProposalLlmProvider {
  readonly name = "fake";
  readonly model: string;

  constructor(options: { model?: string } = {}) {
    this.model = options.model ?? "fake-proposal-v1";
  }

  async generateProposal(input: ProposalLlmInput): Promise<AiPatchProposal> {
    return {
      summary: `Preview based on ${input.retrievedTasks.length} retrieved task(s).`,
      completeTaskIds: [],
      keepOpenTaskIds: input.retrievedTasks.map((task) => task.id),
      createTasks: [],
      confidence: input.retrievedTasks.length > 0 ? "medium" : "low",
      warnings: ["Fake LLM provider does not infer completed work."],
      sourceChunkIds: input.retrievedTasks.map((task) => task.id)
    };
  }
}

export class OllamaProposalLlmProvider implements ProposalLlmProvider {
  readonly name = "ollama";
  readonly model: string;
  private readonly baseUrl: string;
  private readonly numPredict: number;

  constructor(options: { baseUrl?: string; model?: string; numPredict?: number } = {}) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? "http://localhost:11434");
    this.model = options.model ?? "qwen3.5:4b";
    this.numPredict = options.numPredict ?? 2048;
  }

  async generateProposal(input: ProposalLlmInput): Promise<AiPatchProposal> {
    const firstAttempt = await this.requestChat(buildMessages(input, false));
    const parsedFirstAttempt = tryParseProposal(firstAttempt.content);
    if (parsedFirstAttempt.ok) {
      return parsedFirstAttempt.proposal;
    }

    const retryAttempt = await this.requestChat(buildMessages(input, true, parsedFirstAttempt.error.message));
    const parsedRetryAttempt = tryParseProposal(retryAttempt.content);
    if (parsedRetryAttempt.ok) {
      return parsedRetryAttempt.proposal;
    }

    throw buildInvalidJsonError(parsedRetryAttempt.error, retryAttempt.diagnostics);
  }

  private async requestChat(messages: Array<{ role: "system" | "user"; content: string }>): Promise<OllamaChatResult> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: false,
          think: false,
          options: {
            num_predict: this.numPredict
          },
          format: proposalJsonSchema
        })
      });
    } catch (error) {
      throw new Error(`Could not connect to Ollama at ${this.baseUrl}. Is Ollama running? Start Ollama and make sure OLLAMA_BASE_URL is correct. ${formatError(error)}`);
    }

    if (!response.ok) {
      const body = await response.text();
      if (response.status === 404 || body.toLowerCase().includes("not found") || body.toLowerCase().includes("pull")) {
        throw new Error(`Ollama model "${this.model}" is not available. Run: ollama pull ${this.model}`);
      }

      throw new Error(`Ollama chat request failed: ${response.status} ${body}`);
    }

    const payload = await response.json() as OllamaChatPayload;
    const content = payload.message?.content;
    if (typeof content !== "string") {
      throw new Error("Ollama chat response did not include message.content");
    }

    return {
      content,
      diagnostics: {
        content,
        doneReason: payload.done_reason,
        hasThinkingField: typeof payload.message?.thinking === "string" || typeof payload.thinking === "string",
        httpStatus: response.status,
        model: payload.model ?? this.model
      }
    };
  }
}

export function createProposalLlmProvider(config: AppConfig): ProposalLlmProvider {
  if (config.llmProvider === "ollama") {
    return new OllamaProposalLlmProvider({
      baseUrl: config.ollamaBaseUrl,
      model: config.llmModel,
      numPredict: config.llmNumPredict
    });
  }

  return new FakeProposalLlmProvider({ model: config.llmModel });
}

interface OllamaChatPayload {
  model?: string;
  done_reason?: string;
  thinking?: string;
  message?: {
    content?: string;
    thinking?: string;
  };
}

interface OllamaDiagnostics {
  content: string;
  doneReason?: string;
  hasThinkingField: boolean;
  httpStatus: number;
  model: string;
}

interface OllamaChatResult {
  content: string;
  diagnostics: OllamaDiagnostics;
}

type ParseAttemptResult =
  | { ok: true; proposal: AiPatchProposal }
  | { ok: false; error: Error };

function buildMessages(input: ProposalLlmInput, isRepairAttempt: boolean, validationError?: string): Array<{ role: "system" | "user"; content: string }> {
  return [
    {
      role: "system",
      content: [
        "You generate read-only project-plan patch proposals.",
        "Return only one JSON object.",
        "Return only JSON matching the provided schema.",
        "Do not use Markdown fences.",
        "Do not add explanations before or after JSON.",
        "Fill all required fields: summary, completeTaskIds, keepOpenTaskIds, createTasks, confidence, warnings, sourceChunkIds.",
        "The confidence field must be exactly one of these strings: \"low\", \"medium\", or \"high\".",
        "Never return numeric confidence values.",
        "sourceChunkIds should include the retrieved chunk ids used as evidence for the proposal.",
        "Use only allowed retrieved chunk ids.",
        "Do not invent task IDs.",
        "Add a task id to completeTaskIds only when the work note explicitly says that task was already done.",
        "Explicit completion words include: implemented, completed, fixed, added, connected, finished, реализовали, сделали, исправили, добавили, подключили.",
        "Add a task id to keepOpenTaskIds when the work note says it is not done yet or when evidence is insufficient.",
        "Explicit pending phrases include: not implemented yet, still pending, not done, пока не сделали, ещё не реализовано.",
        "Do not be overly cautious: if the note says \"Implemented semantic search\", the task \"Add semantic search later\" belongs in completeTaskIds.",
        "Do not close neighboring tasks just because they are semantically similar.",
        "Do not mark tasks complete unless the user's work note directly supports completion.",
        "When evidence is weak, keep tasks open and add a warning.",
        "Never claim that files were changed.",
        "Example 1: Work note: Implemented semantic search. AI proposals are not implemented yet. Retrieved: task-1 Add semantic search later; task-2 Add AI proposal flow later. Expected completeTaskIds: [\"task-1\"]. Expected keepOpenTaskIds: [\"task-2\"].",
        "Example 2: Work note: Added login form. Error handling is still pending. Retrieved: task-1 Add login form; task-2 Handle login errors. Expected completeTaskIds: [\"task-1\"]. Expected keepOpenTaskIds: [\"task-2\"].",
        "Example 3: Work note: Worked on authorization. Retrieved: task-1 Add login form; task-2 Add logout. Expected completeTaskIds: []. Expected keepOpenTaskIds: [\"task-1\", \"task-2\"]. Expected warnings: [\"insufficient evidence to mark tasks complete\"]."
      ].join(" ")
    },
    {
      role: "user",
      content: JSON.stringify({
        instruction: isRepairAttempt
          ? "The previous response was empty, incomplete, or invalid JSON. Return only corrected JSON matching the same schema. Do not add comments. Use the same retrieved context and allowed ids."
          : "Generate a preview-only proposal. Do not apply changes.",
        previousValidationError: validationError,
        workNote: input.workNote,
        retrievedTasks: input.retrievedTasks.map(serializeTaskForPrompt)
      }, null, 2)
    }
  ];
}

function serializeTaskForPrompt(task: SearchableTaskChunk) {
  return {
    id: task.id,
    taskText: task.taskText,
    sectionTitle: task.sectionTitle,
    similarity: Number(task.similarity.toFixed(4))
  };
}

export function validateAiPatchProposal(value: unknown): AiPatchProposal {
  return parseProposalJson(value);
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function tryParseProposal(content: string): ParseAttemptResult {
  if (!content.trim()) {
    return { ok: false, error: new Error("AI proposal response was empty") };
  }

  try {
    return { ok: true, proposal: parseProposalJsonText(content) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

function buildInvalidJsonError(error: Error, diagnostics: OllamaDiagnostics): Error {
  const diagnosticText = formatDiagnostics(diagnostics);
  if (isIncompleteJsonError(error, diagnostics)) {
    return new Error(`Ollama returned incomplete JSON. Increase LLM_NUM_PREDICT or simplify the proposal context. ${diagnosticText}`);
  }

  return new Error(`Ollama returned invalid AI proposal JSON after retry: ${error.message}. ${diagnosticText}`);
}

function isIncompleteJsonError(error: Error, diagnostics: OllamaDiagnostics): boolean {
  const message = error.message.toLowerCase();
  const doneReason = diagnostics.doneReason?.toLowerCase() ?? "";

  return message.includes("unexpected end of json input")
    || message.includes("unterminated")
    || doneReason.includes("length");
}

function formatDiagnostics(diagnostics: OllamaDiagnostics): string {
  return [
    "Diagnostics:",
    `model=${diagnostics.model}`,
    `httpStatus=${diagnostics.httpStatus}`,
    `done_reason=${diagnostics.doneReason ?? "unknown"}`,
    `contentLength=${diagnostics.content.length}`,
    `hasThinkingField=${diagnostics.hasThinkingField}`,
    `first300=${JSON.stringify(diagnostics.content.slice(0, 300))}`,
    `last300=${JSON.stringify(diagnostics.content.slice(-300))}`
  ].join(" ");
}
