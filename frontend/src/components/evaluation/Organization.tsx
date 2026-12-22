import { useState } from 'react';
import { App, Button, Checkbox, Popconfirm, Select, Space, Tag } from 'antd';
import { useSearchParams } from 'react-router';
import { Link } from '../../navigation';
import {
  assignProject,
  listProjects,
  setArchived,
  type Collection,
  type Grouped,
  type Project,
} from '../../api';
import { useSession } from '../../context/SessionContext';
import { useResource } from '../../hooks/useResource';

export function useProjects(all = false) {
  return useResource('projects:' + all, (signal) => listProjects(signal, all));
}
export function ProjectSelect({
  projects,
  value,
  onChange,
  placeholder = 'No project',
  disabled = false,
  includeArchived = false,
}: {
  projects?: Project[];
  value?: string;
  onChange: (value?: string) => void;
  placeholder?: string;
  disabled?: boolean;
  includeArchived?: boolean;
}) {
  return (
    <Select
      showSearch
      allowClear
      optionFilterProp="label"
      aria-label="Project"
      placeholder={placeholder}
      disabled={disabled}
      value={value}
      onChange={onChange}
      style={{ width: 'min(235px, 70vw)' }}
      options={projects
        ?.filter((p) => includeArchived || !p.archivedAt || p.id === value)
        .map((p) => ({ value: p.id, label: p.name + (p.archivedAt ? ' (archived)' : '') }))}
    />
  );
}
export function useListFilters() {
  const [params, setParams] = useSearchParams();
  const projectId = params.get('projectId') || undefined;
  const archived = params.get('includeArchived') === 'true';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  function set(key: string, value?: string) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }
  return {
    page,
    projectId,
    archived,
    changePage: (p: number) => set('page', p > 1 ? String(p) : undefined),
    projectQuery: projectId ? '?projectId=' + encodeURIComponent(projectId) : '',
    controls: (projects?: Project[]) => (
      <Space wrap style={{ marginBottom: 14 }}>
        {projects && (
          <ProjectSelect
            placeholder="All projects"
            projects={projects}
            includeArchived={archived}
            value={projectId}
            onChange={(v) => set('projectId', v)}
          />
        )}
        <Checkbox
          checked={archived}
          onChange={(e) => {
            const next = new URLSearchParams(params);
            next.delete('page');
            if (e.target.checked) next.set('includeArchived', 'true');
            else {
              next.delete('includeArchived');
              if (projects?.some((p) => p.id === projectId && p.archivedAt))
                next.delete('projectId');
            }
            setParams(next);
          }}
        >
          Show archived
        </Checkbox>
      </Space>
    ),
  };
}
export function ArchiveAction({
  kind,
  item,
  experimentId,
  reload,
}: {
  kind: Collection | 'runs';
  item: { id: string; archivedAt?: string };
  experimentId?: string;
  reload: () => void;
}) {
  const { canWrite } = useSession();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const archived = !!item.archivedAt;
  const action = archived ? 'Restore' : 'Archive';
  return (
    <Space>
      {archived && <Tag>Archived</Tag>}
      {canWrite && (
        <Popconfirm
          title={action + ' this ' + kind.slice(0, -1) + '?'}
          description={
            archived
              ? 'Return it to active lists.'
              : kind === 'projects'
                ? 'Its datasets and experiments will also be hidden.'
                : 'Hide from lists. Execution and metrics stay unchanged.'
          }
          okText={action}
          onConfirm={async () => {
            setBusy(true);
            try {
              await setArchived(kind, item.id, !archived, experimentId);
              message.success(archived ? 'Restored' : 'Archived');
              reload();
            } catch (err) {
              message.error((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Button size="small" type="text" loading={busy}>
            {action}
          </Button>
        </Popconfirm>
      )}
    </Space>
  );
}
export function ProjectLabel({
  projectId,
  kind,
}: {
  projectId?: string;
  kind: 'experiments' | 'datasets';
}) {
  return projectId ? <ProjectLink projectId={projectId} kind={kind} /> : null;
}
function ProjectLink({ projectId, kind }: { projectId: string; kind: string }) {
  const projects = useProjects(true);
  const project = projects.data?.find((p) => p.id === projectId);
  if (!project) return null;
  return (
    <Link
      className="link"
      to={
        '/' +
        kind +
        '?projectId=' +
        encodeURIComponent(projectId) +
        (project.archivedAt ? '&includeArchived=true' : '')
      }
    >
      {project.name}
      {project.archivedAt ? ' (archived)' : ''}
    </Link>
  );
}
export function ProjectCell({
  kind,
  item,
  projects,
  reload,
}: {
  kind: 'datasets' | 'experiments';
  item: Grouped & { id: string };
  projects: Project[];
  reload: () => void;
}) {
  const { canWrite } = useSession();
  const { message } = App.useApp();
  const [editing, setEditing] = useState(false);
  const project = projects.find((p) => p.id === item.projectId);
  const name = project
    ? project.name + (project.archivedAt ? ' (archived)' : '')
    : (item.projectId ?? 'Unassigned');
  if (!canWrite) return <>{name}</>;
  return editing ? (
    <Space>
      <ProjectSelect
        projects={projects}
        value={item.projectId}
        onChange={async (id) => {
          try {
            await assignProject(kind, item.id, id ?? null);
            reload();
            setEditing(false);
          } catch (err) {
            message.error((err as Error).message);
          }
        }}
      />
      <Button size="small" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </Space>
  ) : (
    <Button
      type="link"
      style={{ paddingInline: 0 }}
      title="Change project"
      onClick={() => setEditing(true)}
    >
      {name}
    </Button>
  );
}
