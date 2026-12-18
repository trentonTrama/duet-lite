// Reading what `claude -p --output-format stream-json` writes: one JSON event a line. As the old app does, so a run
// shows the same activity and ends the same way.
import type { RunEnvironment } from '@duet-lite/contract/types';
import { cliTotalsOf, UsageCounter, type CliTotals } from './usage.ts';

/** How a run went, once the CLI has exited. */
export interface Outcome {
  isError: boolean;
  /** Claude's final message, or why the run failed. */
  text: string;
  sessionId: string | null;
  /** What the CLI said the session has cost: more than this call's, if it carried on from an earlier one. */
  costUsd: number | null;
  /** What the CLI said the session has used, for each model. */
  cliTotals: CliTotals | null;
  /** What this call's messages used, counted as they came. */
  counted: UsageCounter;
  /** How full the session was at the end: after compacting, if it compacted. */
  contextTokens: number | null;
  /** What compacting did, for kind `compact`. */
  compacted: { preTokens: number; postTokens: number } | null;
}

/** What changed that the app should see while the run goes on. */
export interface Progress {
  activity?: string;
  sessionId?: string;
  environment?: RunEnvironment;
  /** Every tool the run has, so the policy can learn which to take away next time. */
  tools?: string[];
}

interface StreamEvent {
  type?: string;
  subtype?: string;
  status?: string;
  session_id?: string;
  tools?: string[];
  mcp_servers?: { name?: string; status?: string }[];
  skills?: unknown[];
  plugins?: { name?: string }[];
  permissionMode?: string;
  compact_metadata?: { pre_tokens?: number; post_tokens?: number };
  parent_tool_use_id?: string | null;
  message?: {
    id?: string;
    model?: string;
    usage?: {
      output_tokens?: number;
      input_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
    content?: { type?: string; text?: string; name?: string; input?: Record<string, unknown> }[];
  };
  result?: string;
  is_error?: boolean;
  total_cost_usd?: number;
  modelUsage?: unknown;
}

const SIGNED_OUT = /failed to authenticate|not logged in|please run \/login/i;

export class StreamReader {
  private sessionId: string | null = null;
  private lastText = '';
  private contextTokens: number | null = null;
  private compacted: Outcome['compacted'] = null;
  private result: StreamEvent | null = null;
  private readonly counter = new UsageCounter();

  /** Reads one line. Anything that isn't an event is left for the log alone. */
  read(line: string): Progress {
    const event = parse(line);
    if (!event) return {};
    const progress: Progress = {};
    if (typeof event.session_id === 'string' && event.session_id !== this.sessionId) {
      this.sessionId = event.session_id;
      progress.sessionId = event.session_id;
    }
    if (event.type === 'system' && event.subtype === 'init') {
      const tools = Array.isArray(event.tools) ? event.tools.filter(isString) : [];
      progress.tools = tools;
      progress.environment = {
        mcpServers: (event.mcp_servers ?? []).map((server) => ({
          name: server.name ?? '',
          status: server.status ?? '',
        })),
        mcpToolCount: tools.filter((tool) => tool.startsWith('mcp__')).length,
        skillCount: Array.isArray(event.skills) ? event.skills.length : 0,
        plugins: (event.plugins ?? []).map((plugin) => plugin.name ?? ''),
        permissionMode: event.permissionMode ?? '',
      };
    }
    if (event.type === 'system' && event.subtype === 'status' && event.status === 'compacting') {
      progress.activity = 'Compacting context…';
    }
    if (event.type === 'system' && event.subtype === 'compact_boundary') {
      const meta = event.compact_metadata ?? {};
      this.compacted = { preTokens: meta.pre_tokens ?? 0, postTokens: meta.post_tokens ?? 0 };
    }
    if (event.type === 'assistant') this.readAssistant(event, progress);
    if (event.type === 'result') this.result = event;
    return progress;
  }

  private readAssistant(event: StreamEvent, progress: Progress): void {
    this.counter.read(event);
    const usage = event.message?.usage;
    // How full the context is: everything the model read this turn, fresh and cached. A subagent's turns don't
    // count, since they have a context of their own.
    if (usage && !event.parent_tool_use_id) {
      const total =
        (usage.input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0);
      if (total) this.contextTokens = total;
    }
    for (const block of event.message?.content ?? []) {
      if (block.type === 'tool_use') progress.activity = describeTool(block);
      if (block.type === 'text' && block.text?.trim()) {
        this.lastText = block.text;
        progress.activity = 'Writing…';
      }
    }
  }

  /** How it went, given how the CLI exited and the end of what it wrote to stderr. */
  finish(exit: { code: number | null; error: string | null }, stderr: string): Outcome {
    const common = {
      sessionId: this.sessionId,
      contextTokens: this.compacted?.postTokens || this.contextTokens,
      compacted: this.compacted,
      counted: this.counter,
      cliTotals: null,
    };
    if (exit.error) return { ...common, isError: true, text: exit.error, costUsd: null };
    const result = this.result;
    if (result) {
      const text =
        typeof result.result === 'string' && result.result ? result.result : this.lastText;
      return {
        ...common,
        sessionId: result.session_id ?? this.sessionId,
        // A run that isn't signed in can still end "successfully", saying so.
        isError: result.is_error === true || SIGNED_OUT.test(text),
        text,
        costUsd: typeof result.total_cost_usd === 'number' ? result.total_cost_usd : null,
        cliTotals: cliTotalsOf(result.modelUsage),
      };
    }
    const said = (stderr || this.lastText).trim().slice(-2000);
    return {
      ...common,
      isError: true,
      text: `claude exited with code ${String(exit.code)}.${said ? `\n\n\`\`\`\n${said}\n\`\`\`` : ''}`,
      costUsd: null,
    };
  }
}

/** "Read · src/main.ts": the tool, and the one argument that says what it's doing. */
function describeTool(block: { name?: string; input?: Record<string, unknown> }): string {
  const input = block.input ?? {};
  const arg = [
    input.file_path,
    input.path,
    input.command,
    input.pattern,
    input.url,
    input.description,
  ].find((value) => typeof value === 'string' || typeof value === 'number');
  const name = block.name ?? 'tool';
  if (arg === undefined || arg === '') return name;
  const text = typeof arg === 'number' ? arg.toString() : arg;
  return `${name} · ${text.split('\n')[0]?.slice(0, 80) ?? ''}`;
}

function parse(line: string): StreamEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const value: unknown = JSON.parse(trimmed);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const isString = (value: unknown): value is string => typeof value === 'string';
