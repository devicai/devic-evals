import { Button, Empty, Space, Table, Tabs, Tag } from 'antd';
import { useNavigate, useParams } from 'react-router';
import { getDataset } from '../api';
import { JsonView } from '../components/evaluation/JsonView';
import { ReferenceSteps } from '../components/evaluation/ReferenceSteps';
import { ResourceState } from '../components/evaluation/ResourceState';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';
import { useResource } from '../hooks/useResource';
import { formatDate } from '../lib/format';

function DatasetPage() {
  const { datasetId } = useParams();
  const { canWrite } = useSession();
  const navigate = useNavigate();
  const resource = useResource(`dataset:${datasetId}`, (signal) =>
    getDataset(datasetId, signal),
  );

  return (
    <div style={{ padding: 10 }}>
      <ResourceState resource={resource}>
        {(dataset) => (
          <>
            <PageHeader
              trail={[{ label: 'Datasets', to: '/datasets' }]}
              title={dataset.name}
              details={`Created ${formatDate(dataset.createdAt)}. Datasets do not change, so that experiments stay comparable.`}
              extra={
                canWrite && (
                  <>
                    <Button
                      onClick={() =>
                        navigate(`/datasets/new?from=${encodeURIComponent(dataset.id)}`)
                      }
                    >
                      Copy and edit
                    </Button>
                    <Button
                      type="primary"
                      onClick={() =>
                        navigate(
                          `/experiments/new?dataset=${encodeURIComponent(dataset.id)}`,
                        )
                      }
                    >
                      New experiment
                    </Button>
                  </>
                )
              }
            />
            <Tabs
              items={[
                {
                  key: 'cases',
                  label: `Cases (${dataset.cases.length})`,
                  children: (
                    <Table
                      size="small"
                      rowKey="id"
                      dataSource={dataset.cases}
                      pagination={{
                        pageSize: 20,
                        hideOnSinglePage: true,
                        showSizeChanger: false,
                      }}
                      columns={[
                        {
                          title: 'Case',
                          dataIndex: 'id',
                          width: 180,
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                        },
                        {
                          title: 'Input',
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                          render: (_, item) => (
                            <JsonView
                              value={item.input}
                              label={`Input of ${item.id}`}
                              maxHeight={200}
                            />
                          ),
                        },
                        {
                          title: 'Plan for the supervisor',
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                          render: (_, item) => (
                            <JsonView
                              value={item.plan}
                              label={`Plan of ${item.id}`}
                              maxHeight={200}
                            />
                          ),
                        },
                        {
                          title: 'References',
                          width: 140,
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                          render: (_, item) =>
                            item.referenceIds.length
                              ? item.referenceIds.map((id) => <Tag key={id}>{id}</Tag>)
                              : '—',
                        },
                      ]}
                    />
                  ),
                },
                {
                  key: 'references',
                  label: `References (${dataset.references.length})`,
                  children: dataset.references.length ? (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                      {dataset.references.map((reference) => (
                        <ReferenceSteps key={reference.id} reference={reference} />
                      ))}
                    </Space>
                  ) : (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="This dataset has no recorded tool calls"
                    />
                  ),
                },
              ]}
            />
          </>
        )}
      </ResourceState>
    </div>
  );
}

export default DatasetPage;
