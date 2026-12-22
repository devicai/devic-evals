import { useState } from 'react';
import { App, Button, Form, Input, Modal, Select, Space, Table, Typography } from 'antd';
import { Link } from '../navigation';
import { createProject, setGoals, type Project, type Goals } from '../api';
import { PageHeader } from '../components/PageHeader';
import { ResourceState } from '../components/evaluation/ResourceState';
import { GoalFields, GoalList } from '../components/evaluation/Goals';
import { ArchiveAction, useListFilters, useProjects } from '../components/evaluation/Organization';
import { useSession } from '../context/SessionContext';

function ProjectEditor({
  project,
  close,
  refresh,
}: {
  project?: Project;
  close: () => void;
  refresh: () => void;
}) {
  const { message } = App.useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('agent');
  const [target, setTarget] = useState('');
  const [goals, update] = useState<Goals>(project?.goals ?? {});
  const [saving, setSaving] = useState(false);
  async function submit() {
    setSaving(true);
    try {
      if (project) await setGoals(project.id, goals);
      else
        await createProject({
          name: name.trim(),
          goals,
          ...(target.trim() ? { target: { kind, target: target.trim() } } : {}),
        });
      message.success(project ? 'Project goals updated' : 'Project created');
      refresh();
      close();
    } catch (error) {
      message.error((error as Error).message);
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      width={810}
      title={project ? 'Goals for ' + project.name : 'New project'}
      onCancel={close}
      okText={project ? 'Save goals' : 'Create project'}
      onOk={submit}
      confirmLoading={saving}
      okButtonProps={{ disabled: !project && !name.trim() }}
    >
      {!project && (
        <Form layout="vertical">
          <Form.Item label="Project name" required>
            <Input
              aria-label="Project name"
              maxLength={256}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Form.Item>
          <Form.Item
            label="Target (optional)"
            extra="Set an ID to restrict experiments to this target. Leave blank for a shared project."
          >
            <Space.Compact style={{ width: '100%' }}>
              <Select
                aria-label="Target type"
                style={{ minWidth: 140 }}
                value={kind}
                options={['agent', 'assistant'].map((value) => ({ value, label: value }))}
                onChange={setKind}
              />
              <Input
                aria-label="Target ID"
                placeholder="Target ID"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              />
            </Space.Compact>
          </Form.Item>
        </Form>
      )}
      <Typography.Title level={5}>Default goals</Typography.Title>
      <Typography.Paragraph type="secondary">
        New experiments copy these goals at launch. Existing results keep their original targets.
      </Typography.Paragraph>
      <GoalFields value={goals} onChange={update} />
    </Modal>
  );
}
export default function ProjectsPage() {
  const { canWrite } = useSession();
  const filters = useListFilters();
  const resource = useProjects(filters.archived);
  const [editor, setEditor] = useState<Project | 'new'>();
  const query = (p: Project) =>
    '?projectId=' + encodeURIComponent(p.id) + (filters.archived ? '&includeArchived=true' : '');
  return (
    <div style={{ padding: 10 }}>
      <PageHeader
        title="Projects"
        details="Group datasets and experiments by agent or assistant. Expand a project to see its goals."
        resource={resource}
        extra={
          canWrite && (
            <Button type="primary" onClick={() => setEditor('new')}>
              New project
            </Button>
          )
        }
      />
      {filters.controls()}
      <ResourceState resource={resource}>
        {(projects) => (
          <Table<Project>
            rowKey="id"
            size="small"
            scroll={{ x: 'max-content' }}
            dataSource={projects}
            expandable={{ expandedRowRender: (p) => <GoalList goals={p.goals} /> }}
            pagination={{ hideOnSinglePage: true, pageSize: 20, showSizeChanger: false }}
            locale={{ emptyText: 'There are no projects yet' }}
            columns={[
              { title: 'Project', dataIndex: 'name' },
              {
                title: 'Target',
                render: (_, p) =>
                  p.target ? p.target.kind + ' · ' + p.target.target : 'Any target',
              },
              { title: 'Goals', render: (_, p) => Object.keys(p.goals ?? {}).length },
              {
                title: 'Explore',
                render: (_, p) => (
                  <Space>
                    <Link className="link" to={'/datasets' + query(p)}>
                      Datasets
                    </Link>
                    <Link className="link" to={'/experiments' + query(p)}>
                      Experiments
                    </Link>
                  </Space>
                ),
              },
              {
                title: 'Actions',
                render: (_, p) => (
                  <Space>
                    {canWrite && (
                      <Button type="link" size="small" onClick={() => setEditor(p)}>
                        Edit goals
                      </Button>
                    )}
                    <ArchiveAction kind="projects" item={p} reload={resource.reload} />
                  </Space>
                ),
              },
            ]}
          />
        )}
      </ResourceState>
      {editor && (
        <ProjectEditor
          project={editor === 'new' ? undefined : editor}
          close={() => setEditor(undefined)}
          refresh={resource.reload}
        />
      )}
    </div>
  );
}
