import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CLIExecutor } from '../../src/cli/executor';
import type { CLIResult } from '../../src/types/cli';
import path from 'path';
import { accessSync, constants, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dispatchTool } from '../../src/dispatch';

describe('CLIExecutor', () => {
  let executor: CLIExecutor;
  // Binary path: use env var or resolve from project root
  const testBinaryPath = process.env.GA4_BINARY_PATH || path.resolve(__dirname, '../../../ga4');
  // The execute tests spawn the real CLI. A fresh worktree has none until `make build`.
  const hasBinary = (() => {
    try {
      accessSync(testBinaryPath, constants.X_OK);
      return true;
    } catch {
      console.warn(`executor.test: skipping CLI execution tests, no ga4 binary at ${testBinaryPath} (run make build)`);
      return false;
    }
  })();

  beforeEach(() => {
    executor = new CLIExecutor(testBinaryPath);
  });

  describe('missing binary', () => {
    it('constructs without throwing and fails only the CLI call, with an install hint', async () => {
      const missing = new CLIExecutor('/nonexistent/ga4');
      expect(missing.isBinaryUsable()).toBe(false);
      await expect(missing.execute({ command: '--version', args: [] })).rejects.toThrow(/GA4_BINARY_PATH/);
    });
  });

  describe.skipIf(!hasBinary)('execute', () => {
    it('keeps real GA4 client startup logs off cleanup JSON stdout', async () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'ga4-cleanup-logs-'));
      try {
        const config = path.join(dir, 'project.yaml');
        const credentials = path.join(dir, 'test-service-account.json');
        // The real client initializes, but a config with zero items never makes an API request.
        writeFileSync(config, 'project:\n  name: Empty cleanup\nga4:\n  property_id: "123456789"\n');
        writeFileSync(credentials, JSON.stringify({
          type: 'service_account',
          client_email: 'cleanup-test@example.invalid',
          private_key: 'unused because there are no requests',
          token_uri: 'https://oauth2.googleapis.com/token',
        }));
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', credentials);
        const result = await executor.execute({ command: 'cleanup', args: ['--config', config, '--yes', '--format', 'json'] });
        expect(result.exitCode, result.stderr).toBe(0);
        expect(JSON.parse(result.stdout)).toMatchObject({
          success: true, dry_run: false,
          projects: [{ name: 'Empty cleanup', property_id: '123456789', items: [] }],
        });
        expect(result.stderr).toContain('GA4 client initialized successfully');
      } finally {
        vi.unstubAllEnvs();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('passes a real ga4 cleanup preview through MCP without using GA4', async () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'ga4-cleanup-'));
      try {
        const config = path.join(dir, 'project.yaml');
        writeFileSync(config, [
          'project:', '  name: Sitio (España)', 'ga4:', '  property_id: "123456789"',
          'cleanup:', '  conversions_to_remove: [old_conversion]', '  metrics_to_remove: [old_metric]',
        ].join('\n'));
        const args = { config_path: config, dry_run: true, type: 'metrics' };
        expect(await dispatchTool('ga4_cleanup', args, executor, {})).toMatchObject({
          isError: false,
          output: {
            success: true, dry_run: true,
            projects: [{
              name: 'Sitio (España)', property_id: '123456789',
              items: [{ type: 'metrics', name: 'old_metric', status: 'will_archive' }],
            }],
          },
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('should execute command and capture output', async () => {
      const result: CLIResult = await executor.execute({
        command: '--version',
        args: []
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('ga4 version');
      // stderr may contain warnings (like GOOGLE_APPLICATION_CREDENTIALS)
      expect(result.stderr).toBeDefined();
      expect(result.duration).toBeGreaterThan(0);
    });

    it('should capture stderr on error', async () => {
      const result: CLIResult = await executor.execute({
        command: 'invalid-command',
        args: []
      });

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toBeTruthy();
    });

    it('should pass arguments correctly', async () => {
      const result: CLIResult = await executor.execute({
        command: 'report',
        args: ['--help']
      });

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('report');
    });

    it('should strip ANSI color codes from output', async () => {
      // The ga4 binary uses color codes, executor should strip them
      const result: CLIResult = await executor.execute({
        command: 'report',
        args: ['--help']
      });

      // Should not contain ANSI escape sequences
      expect(result.stdout).not.toMatch(/\x1b\[[0-9;]*m/);
      expect(result.stderr).not.toMatch(/\x1b\[[0-9;]*m/);
    });

    it('should handle timeout', async () => {
      // Use a separate executor with /bin/sleep to test timeout
      const sleepExecutor = new CLIExecutor('/bin/sleep');

      await expect(
        sleepExecutor.execute({
          command: '5', // sleep for 5 seconds
          args: [],
          timeout: 100 // but timeout after 100ms
        })
      ).rejects.toThrow('Command execution timeout after 100ms');
    });

    it('should track execution duration', async () => {
      const startTime = Date.now();

      const result: CLIResult = await executor.execute({
        command: '--version',
        args: []
      });

      const actualDuration = Date.now() - startTime;

      expect(result.duration).toBeGreaterThan(0);
      expect(result.duration).toBeLessThanOrEqual(actualDuration + 10); // Allow 10ms tolerance
    });
  });
});
