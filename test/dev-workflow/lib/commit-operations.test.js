import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { Readable } from 'node:stream';
import { buildCommitMessage, createCommit, readCommitMessage } from '../../../plugins/dev-workflow/lib/commit-operations.js';
import { createMockCcusage, createMockGit } from '../merge-with-costs/helpers.js';

describe('lib/commit-operations.js', () => {
  describe('buildCommitMessage', () => {
    const base = {
      subject: 'Merge feature',
      body: null,
      method: 'merge',
      costs: [{ model: 'm', cost: 1, in: 1, out: 1 }],
      since: '2026-01-01T00:00:00Z',
      sessionId: '-proj'
    };

    // Key order is the trailer's contract, so read it from the raw JSON rather than a parse
    const trailerKeys = (message) => {
      const line = message.split('\n').find(l => l.startsWith('Claude-Cost-Metrics: '));
      return Object.keys(JSON.parse(line.slice('Claude-Cost-Metrics: '.length)));
    };

    it('writes pooled after since and before sessionId', () => {
      const message = buildCommitMessage({ ...base, pooled: ['-proj--wt'] });

      assert.deepEqual(trailerKeys(message), ['method', 'cost', 'since', 'pooled', 'sessionId']);
      assert.match(message, /"pooled":\["-proj--wt"\],"sessionId":"-proj"/);
    });

    it('omits pooled when it is empty', () => {
      const message = buildCommitMessage({ ...base, pooled: [] });

      assert.deepEqual(trailerKeys(message), ['method', 'cost', 'since', 'sessionId']);
    });
  });

  describe("createCommit", () => {
    describe("parameter validation", () => {
      it('throws error when deps parameter is missing', async () => {
        await assert.rejects(
          async () => createCommit({
            message: 'Test commit',
            sessionId: 'test',
            costs: [{ model: 'claude-opus', cost: 0.015 }]
          }),
          /deps parameter required/,
          'Should throw error when deps is missing'
        );
      });

      it('fails with missing subject', async () => {
        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: '',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: createMockGit(), ccusage: testCcusage }
        });

        assert.equal(result.status, 'error');
        assert.match(result.message, /Missing commit subject/);

      });

      it('fails when sessionId is missing', async () => {
        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: createMockGit(), ccusage: testCcusage }
        });

        assert.equal(result.status, 'error');
        assert.match(result.message, /Session ID not provided/);

      });

      it('fails when costs is missing', async () => {
        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          deps: { git: createMockGit(), ccusage: testCcusage }
        });

        assert.equal(result.status, 'error');
        assert.match(result.message, /Cost metrics not provided/);

      });

      it('handles invalid JSON in costs string', async () => {
        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          costs: '{invalid-json}',
          deps: { git: createMockGit(), ccusage: testCcusage }
        });

        assert.equal(result.status, 'error');
        assert.match(result.message, /Invalid JSON in --costs argument/);

      });

      it('validates metrics before committing', async () => {
        const testCcusage = createMockCcusage({
          validateCostMetrics: () => false
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: createMockGit(), ccusage: testCcusage }
        });

        assert.equal(result.status, 'metrics_invalid');

      });
    });

    describe("git execution", () => {
      it('succeeds with providedMessage parameter (no stdin)', async () => {
        const testGit = createMockGit({
          commit: () => ({ exitCode: 0, stdout: '', stderr: '' }),
          getHeadSha: () => 'abc123def456',
          execGit: () => ({ exitCode: 0, stdout: '', stderr: '' })
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Subject\n\nBody',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: testGit, ccusage: testCcusage }
        });

        assert.equal(result.status, 'success');
        assert.equal(result.data.commit_sha, 'abc123def456');

      });

      it('includes method and since in trailer when provided', async () => {
        let capturedMessage = '';
        const testGit = createMockGit({
          commit: (msg) => {
            capturedMessage = msg;
            return { exitCode: 0, stdout: '', stderr: '' };
          },
          getHeadSha: () => 'abc123def456',
          execGit: () => ({ exitCode: 0, stdout: '', stderr: '' })
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        await createCommit({
          message: 'Subject',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015, in: 10, out: 5 }],
          method: 'inc',
          since: '2026-03-05T10:00:00Z',
          deps: { git: testGit, ccusage: testCcusage }
        });

        assert.ok(capturedMessage.includes('Claude-Cost-Metrics:'), 'Should include cost trailer');
        const trailerMatch = capturedMessage.match(/Claude-Cost-Metrics: (.+)/);
        assert.ok(trailerMatch, 'Should find trailer line');
        const trailerObj = JSON.parse(trailerMatch[1]);
        assert.equal(trailerObj.method, 'inc');
        assert.equal(trailerObj.since, '2026-03-05T10:00:00Z');
        assert.equal(trailerObj.sessionId, 'test');

      });

      it('omits since field when null (cumulative mode)', async () => {
        let capturedMessage = '';
        const testGit = createMockGit({
          commit: (msg) => {
            capturedMessage = msg;
            return { exitCode: 0, stdout: '', stderr: '' };
          },
          getHeadSha: () => 'abc123def456',
          execGit: () => ({ exitCode: 0, stdout: '', stderr: '' })
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        await createCommit({
          message: 'Subject',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015, in: 10, out: 5 }],
          method: 'cum',
          since: null,
          deps: { git: testGit, ccusage: testCcusage }
        });

        const trailerMatch = capturedMessage.match(/Claude-Cost-Metrics: (.+)/);
        const trailerObj = JSON.parse(trailerMatch[1]);
        assert.equal(trailerObj.method, 'cum');
        assert.equal('since' in trailerObj, false, 'since should be omitted when null');

      });

      it('returns git_error when git.commit fails', async () => {
        const testGit = createMockGit({
          commit: () => ({
            exitCode: 1,
            stderr: 'nothing to commit'
          })
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: testGit, ccusage: testCcusage }
        });

        assert.equal(result.status, 'git_error');
        assert.ok(result.data.error_message);

      });

      it('returns git_error when getHeadSha returns falsy value', async () => {
        const testGit = createMockGit({
          commit: () => ({ exitCode: 0, stdout: '', stderr: '' }),
          getHeadSha: () => ''
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: testGit, ccusage: testCcusage }
        });

        assert.equal(result.status, 'git_error');
        assert.match(result.message, /Failed to retrieve commit SHA/);

      });

      it('returns git_error when changes still staged', async () => {
        const testGit = createMockGit({
          commit: () => ({ exitCode: 0, stdout: '', stderr: '' }),
          getHeadSha: () => 'abc123',
          execGit: () => ({
            exitCode: 0,
            stdout: 'file.txt\n',
            stderr: ''
          })
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: testGit, ccusage: testCcusage }
        });

        assert.equal(result.status, 'git_error');
        assert.match(result.message, /changes still staged/);

      });

      it('handles unexpected error in catch block', async () => {
        const testGit = createMockGit({
          commit: () => {
            throw new Error('Unexpected');
          }
        });

        const testCcusage = createMockCcusage({
          validateCostMetrics: () => true
        });

        const result = await createCommit({
          message: 'Test',
          sessionId: 'test',
          costs: [{ model: 'claude-opus', cost: 0.015 }],
          deps: { git: testGit, ccusage: testCcusage }
        });

        assert.equal(result.status, 'error');
        assert.match(result.message, /Unexpected/);

      });
    });
  });

  describe("readCommitMessage", () => {
    it('parses subject-only message', async () => {
      const stream = Readable.from([Buffer.from('Single line')]);
      const result = await readCommitMessage(stream);

      assert.equal(result.subject, 'Single line');
      assert.equal(result.body, '');
    });

    it('parses message with blank line separator', async () => {
      const stream = Readable.from([Buffer.from('Subject\n\nBody')]);
      const result = await readCommitMessage(stream);

      assert.equal(result.subject, 'Subject');
      assert.equal(result.body, 'Body');
    });

    it('parses message without blank separator', async () => {
      const stream = Readable.from([Buffer.from('Subject\nBody immediately')]);
      const result = await readCommitMessage(stream);

      assert.equal(result.subject, 'Subject');
      assert.equal(result.body, 'Body immediately');
    });

    it('handles empty input', async () => {
      const stream = Readable.from([Buffer.from('')]);
      const result = await readCommitMessage(stream);

      assert.equal(result.subject, '');
      assert.equal(result.body, '');
    });
  });
});
