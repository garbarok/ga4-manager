/**
 * Result of CLI command execution
 */
export interface CLIResult {
  /** Exit code from the process */
  exitCode: number;
  /** Standard output (ANSI codes stripped) */
  stdout: string;
  /** Standard error (ANSI codes stripped) */
  stderr: string;
  /** Execution duration in milliseconds */
  duration: number;
}

/**
 * Parameters for CLI execution
 */
export interface CLIExecuteParams {
  /** Command name (e.g., 'setup', 'report', 'cleanup') */
  command: string;
  /** Command arguments */
  args: string[];
  /** Optional timeout in milliseconds (default: 30000) */
  timeout?: number;
}
