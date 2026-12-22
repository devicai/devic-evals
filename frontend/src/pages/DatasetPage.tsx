import { InitialInput } from '../components/evaluation/InitialInput';
import {ArchiveAction, ProjectLabel} from '../components/evaluation/Organization';
import { Alert, Button, Empty, Space, Table, Tabs, Tag } from 'antd';
import { useParams, useSearchParams } from 'react-router';
import { useNavigate } from '../navigation';
import { getDataset } from '../api';
import { JsonView } from '../components/evaluation/JsonView';
import { ReferenceSteps } from '../components/evaluation/ReferenceSteps';
import { ResourceState } from '../components/evaluation/ResourceState';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';
import { useResource } from '../hooks/useResource';
import { resolveEvidence } from '../lib/evidence';
import { formatDate } from '../lib/format';

function DatasetPage() {
  const { datasetId } = useParams();
  const { canWrite } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const evidence = params.get('evidence');
  const selected = !evidence && params.get('reference');
  const resource = useResource(`dataset:${datasetId}`, (signal) =>
    getDataset(datasetId, signal),
  );

  const source = resource.data && evidence && resolveEvidence(resource.data, evidence);
  return (
    <div style={{ padding: 10 }}>
      <ResourceState resource={resource}>
        {(dataset) => (
          <>
            <PageHeader
              trail={[{ label: 'Datasets', to: '/datasets' }]}
              title={dataset.name}
              tag={<Space><ProjectLabel projectId={dataset.projectId} kind="datasets"/><ArchiveAction kind="datasets" item={dataset} reload={resource.reload}/></Space>}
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
                      type="primary" disabled={!!dataset.archivedAt}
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
              activeKey={evidence !== null || params.get('tab') === 'references' ? 'references' : 'cases'}
              onChange={(tab) => setParams(tab === 'references' ? { tab } : {})}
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
                          render: (_, item) => (
                            <>
                              {item.title && <div><strong>{item.title}</strong></div>}
                              {item.id}
                            </>
                          ),
                          width: 180,
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                        },
                        {
                          title: 'Input',
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                          render: (_, item) => (
                            <InitialInput
                              item={item} datasetId={dataset.id}
                              label={`Input of ${item.id}`}
                              maxHeight={200}
                            />
                          ),
                        },
                        {
                          title: 'Plan for the supervisor',
                          onCell: () => ({ style: { verticalAlign: 'top' } }),
                          render: (_, item) => (
                            <>
                              {item.expectations?.map((point) => (
                                <p key={point.id}><b>{point.id}</b> · {point.text}</p>
                              ))}
                              <JsonView
                                value={item.plan}
                                label={`Plan of ${item.id}`}
                                maxHeight={200}
                              />
                            </>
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
                  children: evidence !== null && !source ? (
                    <Alert
                      type="warning"
                      message="This step is missing from the dataset"
                      action={<Button onClick={() => setParams({ tab: 'references' })}>See all references</Button>}
                    />
                  ) : dataset.references.length ? (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                      {selected && <Button onClick={()=>setParams({tab:'references'})}>Show all references</Button>}
                      {selected && !dataset.references.some(({id})=>id===selected) && <Alert type="warning" message="Reference not found" />}
                      {dataset.references.filter(({id})=>!selected || selected===id).map((reference) => (
                        <ReferenceSteps
                          key={reference.id}
                          reference={reference}
                          selectedStep={source && source.reference === reference ? source.position : undefined}
                        />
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
