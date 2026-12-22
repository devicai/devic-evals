import {
  ArchiveAction,
  ProjectCell,
  useListFilters,
  useProjects,
} from '../components/evaluation/Organization';
import { Button, Table } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { Link, useNavigate } from '../navigation';
import { listDatasets, type DatasetSummary } from '../api';
import { ResourceState } from '../components/evaluation/ResourceState';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';
import { useResource } from '../hooks/useResource';
import { formatDate, formatNumber } from '../lib/format';

const PAGE_SIZE = 20;

function DatasetsPage() {
  const { canWrite } = useSession();
  const navigate = useNavigate();
  const filters = useListFilters();
  const { page, archived, projectId } = filters;
  const projects = useProjects(true);
  const resource = useResource(`datasets:${page}:${archived}:${projectId ?? ''}`, (signal) =>
    listDatasets(PAGE_SIZE, (page - 1) * PAGE_SIZE, signal, archived, projectId),
  );

  return (
    <div style={{ padding: 10 }}>
      <PageHeader
        title="Datasets"
        details="Cases to test and the recorded tool calls that back the simulated replies."
        resource={resource}
        extra={
          canWrite && (
            <Button
              type="primary"
              icon={<FontAwesomeIcon icon={faPlus} />}
              onClick={() => navigate('/datasets/new' + filters.projectQuery)}
            >
              New dataset
            </Button>
          )
        }
      />
      {filters.controls(projects.data ?? [])}
      <ResourceState resource={resource}>
        {({ data, pagination }) => (
          <Table<DatasetSummary>
            size="small"
            rowKey="id"
            dataSource={data}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: 'There are no datasets yet' }}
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
                  <Link className="link" to={`/datasets/${encodeURIComponent(item.id)}`}>
                    {item.name}
                  </Link>
                ),
              },
              {
                title: 'Project',
                render: (_, item) => (
                  <ProjectCell
                    kind="datasets"
                    item={item}
                    projects={projects.data ?? []}
                    reload={resource.reload}
                  />
                ),
              },
              { title: 'Cases', render: (_, item) => formatNumber(item.cases) },
              {
                title: 'References',
                render: (_, item) => formatNumber(item.references),
              },
              {
                title: 'Created',
                render: (_, item) => formatDate(item.createdAt),
              },
              {
                title: 'Actions',
                render: (_, item) => (
                  <ArchiveAction kind="datasets" item={item} reload={resource.reload} />
                ),
              },
            ]}
          />
        )}
      </ResourceState>
    </div>
  );
}

export default DatasetsPage;
