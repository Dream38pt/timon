import { loadConfig } from './agent-config.js';
import { dbApi } from './db.js';

export type ProjectMemoryScope = { project: string | null };

/** A dispatcher's snapshot is authoritative across turns. Missing scope grants no project. */
export function missionProjectMemory(missionId?: string | null): ProjectMemoryScope | undefined {
  const mission = missionId ? dbApi.getMission(missionId) : undefined;
  if (!mission) return undefined;
  if (mission.source_channel === 'dispatcher' && mission.source_meta) {
    const source = JSON.parse(mission.source_meta) as { memory_project?: string | null } | null;
    if (source && Object.hasOwn(source, 'memory_project')) {
      const project = source.memory_project;
      return { project: typeof project === 'string' && dbApi.getProjectRow(project) ? project : null };
    }
  }
  return loadConfig(mission.agent_name).project_memory_isolation ? { project: null } : undefined;
}
