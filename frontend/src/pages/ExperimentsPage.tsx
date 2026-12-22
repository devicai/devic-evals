import {
  ArchiveAction,
  ProjectCell,
  useListFilters,
  useProjects,
} from '../components/evaluation/Organization';
import { configurationLabel, configurations } from '../lib/configurations';
import { Button, Space, Table, Tag } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { Link, useNavigate } from '../navigation';
import { listExperiments, type ExperimentSummary } from '../api';
import { ResourceState } from '../components/evaluation/ResourceState';
import { BaselineTag, StatusTag } from '../components/evaluation/Tags';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';
import { useResource } from '../hooks/useResource';
import { formatDate } from '../lib/format';

const PAGE_SIZE = 20;

function ExperimentsPage() {
  const { canWrite } = useSession();
  const navigate = useNavigate();
  const filters = useListFilters();
  const { page, archived, projectId } = filters;
  const projects = useProjects(true);
  const resource = useResource(
    `experiments:${page}:${archived}:${projectId ?? ''}`,
    (signal) => listExperiments(PAGE_SIZE, (page - 1) * PAGE_SIZE, signal, archived, projectId),
    ({ data }) => data.some(({ status }) => status === 'running' || status === 'grading') && 10_000,
  );

  return (
    <div style={{ padding: 10 }}>
      <PageHeader
        title="Experiments"
        details="Compare how models behave on the same cases, with simulated tools."
        resource={resource}
        extra={
          canWrite && (
            <Button
              type="primary"
              icon={<FontAwesomeIcon icon={faPlus} />}
              onClick={() => navigate('/experiments/new' + filters.projectQuery)}
            >
              New experiment
            </Button>
          )
        }
      />
      {filters.controls(projects.data ?? [])}
      <ResourceState resource={resource}>
        {({ data, pagination }) => (
          <Table<ExperimentSummary>
            size="small"
            rowKey="id"
            dataSource={data}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: 'There are no experiments yet' }}
            pagination={{
              current: page,
              pageSize: PAGE_SIZE,
              total: pagination.total,
              showSizeChanger: false,
              hideOnSinglePage: page === 1,
              onChange: filters.changePage,
            }}
            columns={[
              {
                title: 'Name',
                render: (_, item) => (
                  <Link className="link" to={`/experiments/${encodeURIComponent(item.id)}`}>
                    {item.name}
                  </Link>
                ),
              },
              {
                title: 'Project',
                render: (_, item) => (
                  <ProjectCell
                    kind="experiments"
                    item={item}
                    projects={projects.data ?? []}
                    reload={resource.reload}
                  />
                ),
              },
              {
                title: 'Status',
                render: (_, item) => <StatusTag status={item.status} />,
              },
              {
                title: 'Models',
                render: (_, item) => (
                  <Space size={4} wrap>
                    {configurations(item.models, item.reasoningEfforts, item.contextVariants)
                      .map(configurationLabel)
                      .map((model, index) => (
                        <span key={model}>
                          <Tag>{model}</Tag>
                          {index === 0 &&
                            (item.models.length > 1 ||
                              (item.contextVariants?.length ?? 0) > 1 ||
                              (item.reasoningEfforts?.length ?? 0) > 1) && <BaselineTag />}
                        </span>
                      ))}
                  </Space>
                ),
              },
              {
                title: 'Supervisor',
                render: (_, item) => (item.mode === 'internal' ? 'Internal' : 'External'),
              },
              {
                title: 'Created',
                render: (_, item) => formatDate(item.createdAt),
              },
              {
                title: 'Actions',
                render: (_, item) => (
                  <ArchiveAction kind="experiments" item={item} reload={resource.reload} />
                ),
              },
            ]}
          />
        )}
      </ResourceState>
    </div>
  );
}

export default ExperimentsPage;
