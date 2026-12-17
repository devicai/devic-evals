import { Button, Table } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { Link, useNavigate, useSearchParams } from 'react-router';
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
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const resource = useResource(`datasets:${page}`, (signal) =>
    listDatasets(PAGE_SIZE, (page - 1) * PAGE_SIZE, signal),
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
              onClick={() => navigate('/datasets/new')}
            >
              New dataset
            </Button>
          )
        }
      />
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
              onChange: (next) => setParams(next > 1 ? { page: `${next}` } : {}),
            }}
            columns={[
              {
                title: 'Name',
                render: (_, item) => (
                  <Link
                    className="link"
                    to={`/datasets/${encodeURIComponent(item.id)}`}
                  >
                    {item.name}
                  </Link>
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
            ]}
          />
        )}
      </ResourceState>
    </div>
  );
}

export default DatasetsPage;
