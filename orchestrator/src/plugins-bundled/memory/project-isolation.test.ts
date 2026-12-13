import { createTestAccount } from '../../../tests/helpers/accounts.js';
import '../../test-home.js';
import '../../../tests/helpers/paid-license.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';

const { dbApi } = await import('../../db.js');
const { agentDir } = await import('../../paths.js');
const { issueMissionApiToken } = await import('../../users/api-tokens.js');
const { createDaemonAuthMiddleware } = await import('../http/auth.js');
const { registerRoutes } = await import('./routes.js');
const { missionProjectMemory } = await import('../../mission-project-memory.js');

const agent = 'coding-witness';
const agentFolder = agentDir(agent);
mkdirSync(agentFolder, { recursive: true });
const config = join(agentFolder, 'config.json');
writeFileSync(config, JSON.stringify({ project_memory_isolation: true }));
const owner = createTestAccount(dbApi, { email: 'owner@example.test', name: 'Owner', passwordHash: 'unused' });
for (const project of ['alpha', 'beta']) {
  dbApi.upsertProject(project, {});
  dbApi.insertRule({ scope: 'project', project, kind: 'rule', text: `project witness ${project}` });
  dbApi.createMission(project, agent, 'Work on the assigned card', {
    channel: 'dispatcher', meta: { memory_project: project },
  }, owner.id);
}
dbApi.insertRule({ scope: 'global', kind: 'rule', text: 'project witness global' });
dbApi.createMission('outside', agent, 'Non-Kanban mission', { channel: 'ui' }, owner.id);

const app = express();
app.use(createDaemonAuthMiddleware({ token: 'test-operator', required: true }));
app.use(express.json());
registerRoutes(app);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
test.after(() => { server.closeAllConnections(); server.close(); });
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const call = (path: string, token?: string) => fetch(`${base}${path}`, {
  headers: token ? { authorization: `Bearer ${token}` } : undefined,
});

test('one profile uses each card’s project rules throughout the mission', async () => {
  const tokens = ['alpha', 'beta'].map(issueMissionApiToken);
  const searches = await Promise.all(tokens.map((token) => call('/api/memory/search?q=witness', token)));
  for (const [index, response] of searches.entries()) {
    const project = ['alpha', 'beta'][index]!;
    assert.equal(response.status, 200);
    const body = await response.json() as { hits: { text: string }[] };
    assert.deepEqual(body.hits.map((hit) => hit.text), [`project witness ${project}`]);
  }
  assert.equal((await call('/api/projects/beta/memory', tokens[0])).status, 403);
  assert.equal((await call('/api/agents/coding-witness/memory', tokens[0])).status, 403);
  assert.equal((await call('/api/memory/rules', issueMissionApiToken('outside'))).status, 403);
  assert.equal((await call('/api/memory/rules')).status, 401);
  assert.equal((await call('/api/memory/search?q=witness')).status, 401);

  writeFileSync(config, JSON.stringify({ project_memory_isolation: false }));
  assert.deepEqual(missionProjectMemory('alpha'), { project: 'alpha' });
  assert.deepEqual(missionProjectMemory('beta'), { project: 'beta' });
  assert.equal(missionProjectMemory('outside'), undefined);
});
