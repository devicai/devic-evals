import { useState } from 'react';
import { App, Button, Card, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import { Link, useNavigate, useParams } from 'react-router';
import {
  createCatalog,
  listCatalogs,
  queryCatalog,
  type CatalogSummary,
  type CatalogTool,
} from '../api';
import { useResource } from '../hooks/useResource';
import { useSession } from '../context/SessionContext';
import { ResourceState } from '../components/evaluation/ResourceState';
import { PageHeader } from '../components/PageHeader';
import { JsonView } from '../components/evaluation/JsonView';

const example = JSON.stringify(
  {
    name: 'Directory',
    version: '1',
    initiallyLoaded: [],
    tools: [
      {
        name: 'find_contact',
        group: 'Contacts',
        description: 'Look up a contact by email',
        inputSchema: { type: 'object', properties: { email: { type: 'string' } } },
      },
    ],
  },
  null,
  2,
);

function ToolDetails({ id, name }: { id: string; name: string }) {
  const result = useResource(JSON.stringify([id, name]), (signal) =>
    queryCatalog<{ tools: CatalogTool[] }>(id, { op: 'describe', names: [name] }, signal),
  );
  return (
    <ResourceState resource={result}>
      {(data) => <JsonView value={data.tools[0]} label="Tool definition" />}
    </ResourceState>
  );
}

function Browser({ id }: { id: string }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const meta = useResource(id, (signal) =>
    queryCatalog<CatalogSummary>(id, { op: 'summary' }, signal),
  );
  const search = useResource(JSON.stringify([id, query, page]), (signal) =>
    queryCatalog<{ tools: CatalogTool[]; total: number }>(
      id,
      { op: 'search', query, page, limit: 10 },
      signal,
    ),
  );
  return (
    <>
      <ResourceState resource={meta}>
        {(c) => (
          <>
            <PageHeader
              title={c.name}
              trail={[{ label: 'Tool catalogs', to: '/catalogs' }]}
              tag={<Tag color="blue">{c.provider}</Tag>}
              details={
                <Space wrap>
                  <Typography.Text>
                    {c.totalTools} tools · {c.initiallyLoaded.length} initially loaded
                  </Typography.Text>
                  <Typography.Text type="secondary" ellipsis style={{ maxWidth: 200 }}>
                    Version {c.version}
                  </Typography.Text>
                </Space>
              }
            />
            <Typography.Text code copyable>
              {id}
            </Typography.Text>
            <div style={{ marginTop: 12 }}>
              <Space wrap>
                {c.groups.map((g) => (
                  <Tag key={g}>{g}</Tag>
                ))}
              </Space>
            </div>
          </>
        )}
      </ResourceState>
      <Card style={{ marginTop: 14 }} title="Explore tools">
        <Input.Search
          allowClear
          placeholder="Search by name or intent"
          enterButton="Search"
          onSearch={(value) => {
            setQuery(value.trim());
            setPage(1);
          }}
        />
        <Typography.Paragraph type="secondary" style={{ margin: '8px 0 16px' }}>
          These searches do not change any run. Expand a tool to fetch its input schema.
        </Typography.Paragraph>
        <ResourceState resource={search}>
          {(data) => (
            <Table<CatalogTool>
              rowKey="name"
              dataSource={data.tools}
              size="small"
              pagination={{
                total: data.total,
                pageSize: 10,
                current: page,
                showSizeChanger: false,
                onChange: setPage,
              }}
              expandable={{ expandedRowRender: (t) => <ToolDetails id={id} name={t.name} /> }}
              columns={[
                {
                  title: 'Tool',
                  render: (_, t) => <Typography.Text code>{t.name}</Typography.Text>,
                },
                { title: 'Group', dataIndex: 'group' },
                { title: 'Description', dataIndex: 'description' },
                {
                  title: 'Initial state',
                  render: (_, t) =>
                    meta.data?.initiallyLoaded.includes(t.name) ? (
                      <Tag color="green">Loaded</Tag>
                    ) : (
                      <Tag>Discoverable</Tag>
                    ),
                },
              ]}
            />
          )}
        </ResourceState>
      </Card>
    </>
  );
}

export default function CatalogsPage() {
  const { catalogId } = useParams();
  const { canWrite } = useSession();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState(example);
  const list = useResource(String(page), (signal) => listCatalogs(signal, (page - 1) * 20, 20));
  const save = async () => {
    setBusy(true);
    try {
      const c = await createCatalog(JSON.parse(body));
      setOpen(false);
      list.reload();
      navigate('/catalogs/' + encodeURIComponent(c.id));
    } catch (error) {
      message.error(error instanceof SyntaxError ? 'Invalid JSON' : (error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ padding: 10 }}>
      {catalogId ? (
        <Browser key={catalogId} id={catalogId} />
      ) : (
        <>
          <PageHeader
            title="Tool catalogs"
            resource={list}
            details="Frozen versions for private searches, discovery tests and replay."
            extra={
              canWrite && (
                <Button type="primary" onClick={() => setOpen(true)}>
                  New catalog
                </Button>
              )
            }
          />
          <ResourceState resource={list}>
            {(data) => (
              <Table<CatalogSummary>
                rowKey="id"
                dataSource={data.data}
                size="small"
                pagination={{
                  total: data.pagination.total,
                  current: page,
                  pageSize: 20,
                  showSizeChanger: false,
                  onChange: setPage,
                }}
                columns={[
                  {
                    title: 'Catalog',
                    render: (_, c) => (
                      <Link className="link" to={'/catalogs/' + encodeURIComponent(c.id)}>
                        {c.name}
                      </Link>
                    ),
                  },
                  { title: 'Version', dataIndex: 'version', ellipsis: true },
                  { title: 'Provider', dataIndex: 'provider' },
                  { title: 'Tools', dataIndex: 'totalTools' },
                  {
                    title: 'ID',
                    render: (_, c) => (
                      <Typography.Text copyable={{ text: c.id }} code>
                        {c.id.slice(0, 12)}
                      </Typography.Text>
                    ),
                  },
                ]}
              />
            )}
          </ResourceState>
          <Modal
            title="Freeze a tool catalog"
            open={open}
            onCancel={() => setOpen(false)}
            okText="Create catalog"
            onOk={save}
            confirmLoading={busy}
            width={680}
          >
            <p>Include authorized definitions only. Remove credentials and connection details.</p>
            <Input.TextArea
              aria-label="Catalog JSON"
              value={body}
              rows={16}
              className="code-input"
              onChange={(e) => setBody(e.target.value)}
            />
          </Modal>
        </>
      )}
    </div>
  );
}
