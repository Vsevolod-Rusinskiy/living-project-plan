import type { AiPatchProposal, ProposalConfidence } from "./types.js";

export const proposalJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "summary",
    "completeTaskIds",
    "keepOpenTaskIds",
    "createTasks",
    "confidence",
    "warnings",
    "sourceChunkIds"
  ],
  properties: {
    summary: { type: "string" },
    completeTaskIds: {
      type: "array",
      items: { type: "string" }
    },
    keepOpenTaskIds: {
      type: "array",
      items: { type: "string" }
    },
    createTasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["sectionTitle", "parentTaskId", "text", "reason"],
        properties: {
          sectionTitle: { type: "string" },
          parentTaskId: { anyOf: [{ type: "string" }, { type: "null" }] },
          text: { type: "string" },
          reason: { type: "string" }
        }
      }
    },
    confidence: {
      type: "string",
      enum: ["low", "medium", "high"]
    },
    warnings: {
      type: "array",
      items: { type: "string" }
    },
    sourceChunkIds: {
      type: "array",
      items: { type: "string" }
    }
  }
} as const;

export function parseProposalJson(value: unknown): AiPatchProposal {
  if (!isRecord(value)) {
    throw new Error("AI proposal must be a JSON object");
  }

  const summary = readString(value.summary, "summary");
  const completeTaskIds = readStringArray(value.completeTaskIds, "completeTaskIds");
  const keepOpenTaskIds = readStringArray(value.keepOpenTaskIds, "keepOpenTaskIds");
  const warnings = readStringArray(value.warnings, "warnings");
  const sourceChunkIds = readStringArray(value.sourceChunkIds, "sourceChunkIds");
  const confidence = readConfidence(value.confidence);
  const createTasks = readCreateTasks(value.createTasks);

  return {
    summary,
    completeTaskIds,
    keepOpenTaskIds,
    createTasks,
    confidence,
    warnings,
    sourceChunkIds
  };
}

export function parseProposalJsonText(text: string): AiPatchProposal {
  try {
    return parseProposalJson(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`AI proposal response was not valid JSON: ${error.message}`);
    }

    throw error;
  }
}

function readCreateTasks(value: unknown): AiPatchProposal["createTasks"] {
  if (!Array.isArray(value)) {
    throw new Error("createTasks must be an array");
  }

  return value.map((item, index) => {
    if (!isRecord(item)) {
      throw new Error(`createTasks[${index}] must be an object`);
    }

    const text = readString(item.text, `createTasks[${index}].text`).trim();
    if (!text) {
      throw new Error(`createTasks[${index}].text must not be empty`);
    }

    const parentTaskId = item.parentTaskId;
    if (parentTaskId !== null && typeof parentTaskId !== "string") {
      throw new Error(`createTasks[${index}].parentTaskId must be a string or null`);
    }

    return {
      sectionTitle: readString(item.sectionTitle, `createTasks[${index}].sectionTitle`),
      parentTaskId,
      text,
      reason: readString(item.reason, `createTasks[${index}].reason`)
    };
  });
}

function readConfidence(value: unknown): ProposalConfidence {
  if (value === "low" || value === "medium" || value === "high") {
    return value;
  }

  throw new Error("confidence must be one of: low, medium, high");
}

function readString(value: unknown, fieldName: string): string {
  if (typeof value !== "string") {
    throw new Error(`${fieldName} must be a string`);
  }

  return value;
}

function readStringArray(value: unknown, fieldName: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${fieldName} must be an array of strings`);
  }

  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
