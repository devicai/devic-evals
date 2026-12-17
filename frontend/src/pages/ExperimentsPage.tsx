import { Button, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Link, useSearchParams } from 'react-router';
import { listExperiments, type ExperimentSummary } from '../api';
import { ResourceState } from '../components/evaluation/ResourceState';
import { BaselineTag, StatusTag } from '../components/evaluation/Tags';
import { useResource } from '../hooks/useResource';
import { formatDate } from '../lib/format';

const { Title, Paragraph } = Typography;
const PAGE_SIZE = 20;

function ExperimentsPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const resource = useResource(
    `experiments:${page}`,
    (signal) => listExperiments(PAGE_SIZE, (page - 1) * PAGE_SIZE, signal),
    ({ data }) =>
      data.some(({ status }) => status === 'running' || status === 'grading') &&
      10_000,
  );

  return (
    <div style={{ padding: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <Title level={4} style={{ marginTop: 0 }}>Experiments</Title>
          <Paragraph type="secondary">
            Compare how models behave on the same cases, with simulated tools.
          </Paragraph>
        </div>
        <Tooltip title="Refresh">
          <Button
            type="text"
            aria-label="Refresh"
            loading={resource.loading}
            icon={<FontAwesomeIcon icon={faRotateRight} />}
            onClick={resource.reload}
          />
        </Tooltip>
      </div>
      <ResourceState resource={resource}>
        {({ data, pagination }) => (
          <Table<ExperimentSummary>
            size="small"
            rowKey="id"
            dataSource={data}
            scroll={{ x: 'max-content' }}
            locale={{
              emptyText:
                'There are no experiments yet. Create one through the API to see it here.',
            }}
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
                    to={`/experiments/${encodeURIComponent(item.id)}`}
                  >
                    {item.name}
                  </Link>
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
                    {item.models.map((model, index) => (
                      <span key={model}>
                        <Tag>{model}</Tag>
                        {index === 0 && item.models.length > 1 && <BaselineTag />}
                      </span>
                    ))}
                  </Space>
                ),
              },
              {
                title: 'Supervisor',
                render: (_, item) =>
                  item.mode === 'internal' ? 'Internal' : 'External',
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

export default ExperimentsPage;
