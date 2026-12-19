/**
 * A model reached through Claude Code's headless mode (`claude -p`), so that
 * a match runs on the Claude plan the machine is signed in to and needs no
 * API key. Each player is a conversation of its own, resumed every turn.
 */
import {spawn} from 'node:child_process';
import type {Model} from './general.ts';

const TIMEOUT_MS = 5 * 60_000;

/** What `claude -p --output-format json` prints, as far as it is read. */
interface Result {
  is_error?: boolean;
  result?: string;
  session_id?: string;
  structured_output?: unknown;
  /** The whole conversation's cost so far at API prices, by its estimate. */
  total_cost_usd?: number;
}

/**
 * The environment for a player. An API key would be used ahead of the plan
 * and billed, so it is left out, as is what a Claude Code session this may
 * have been started from says about itself. A token made by
 * `claude setup-token` belongs to the plan and stays.
 */
export function playerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) =>
        name === 'CLAUDE_CODE_OAUTH_TOKEN' ||
        !/^(ANTHROPIC_|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDE_EFFORT$)/.test(
          name,
        ),
    ),
  );
}

export interface ClaudeOptions {
  /** A model's name, or an alias: opus, sonnet, haiku. */
  model: string;
  effort: string;
  system: string;
  /** An empty directory to run in, so that no project is read. */
  cwd: string;
}

export class ClaudeCode implements Model {
  readonly #options: ClaudeOptions;
  #session: string | undefined;
  #cost = 0;

  constructor(options: ClaudeOptions) {
    this.#options = options;
  }

  /** What the conversation would have cost at API prices, in dollars. */
  get cost(): number {
    return this.#cost;
  }

  async ask(message: string, schema: object): Promise<unknown> {
    const {model, effort, system} = this.#options;
    const result = await this.#run(
      [
        ['-p', '--output-format', 'json'],
        ['--model', model, '--effort', effort],
        ['--system-prompt', system],
        ['--json-schema', JSON.stringify(schema)],
        // It plays the game and nothing else: no tools, no MCP servers, and
        // none of the machine's own instructions or hooks.
        ['--tools', '', '--strict-mcp-config', '--safe-mode'],
        this.#session ? ['--resume', this.#session] : [],
      ].flat(),
      message,
    );
    if (result.is_error || result.structured_output === undefined) {
      throw new Error(`${model}: ${result.result ?? 'no answer'}`);
    }
    this.#session = result.session_id;
    this.#cost = result.total_cost_usd ?? this.#cost;
    return result.structured_output;
  }

  #run(args: string[], input: string): Promise<Result> {
    return new Promise((resolve, reject) => {
      const child = spawn('claude', args, {
        cwd: this.#options.cwd,
        env: playerEnv(process.env),
        timeout: TIMEOUT_MS,
      });
      let out = '';
      let err = '';
      child.stdout.setEncoding('utf8').on('data', (s: string) => (out += s));
      child.stderr.setEncoding('utf8').on('data', (s: string) => (err += s));
      child.on('error', reject);
      child.on('close', code => {
        // A failed run prints its result too, with the reason in it.
        try {
          resolve(JSON.parse(out) as Result);
        } catch {
          reject(new Error(`claude exited with ${code}: ${err || out}`));
        }
      });
      // A child that died early closes the pipe: `close` tells why.
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    });
  }
}
