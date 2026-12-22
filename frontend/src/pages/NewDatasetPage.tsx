import { ProjectSelect, useProjects } from '../components/evaluation/Organization';
import { useMemo, useState } from 'react';
import { App, Button, Form, Input, Segmented, Space, Typography, Upload } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faFileArrowUp } from '@fortawesome/free-solid-svg-icons';
import { useSearchParams } from 'react-router';
import { useNavigate } from '../navigation';
import { createDataset, getDataset, type ApiError, type Dataset, type DatasetInput } from '../api';
import { ResourceState } from '../components/evaluation/ResourceState';
import { DatasetFields, EMPTY_CASE } from '../components/forms/DatasetFields';
import { AuthorOnly, SubmitError } from '../components/forms/shared';
import { PageHeader } from '../components/PageHeader';
import { useResource } from '../hooks/useResource';
import {
  datasetProblems,
  fromDataset,
  MAX_DATASET_BYTES,
  toDataset,
  type DatasetDraft,
} from '../lib/drafts';

const EMPTY: DatasetDraft = { name: '', cases: [EMPTY_CASE], references: [] };

const EXAMPLE: DatasetInput = {
  name: 'Order support',
  cases: [
    {
      id: 'late-order',
      input: 'Where is my order A-100?',
      plan: { goal: 'Give the new delivery date' },
      inputSource: { kind: 'synthetic', generator: 'Example supervisor' },
      referenceIds: ['orders'],
    },
  ],
  references: [
    {
      id: 'orders',
      systemPrompt: 'Look up the requested order before reporting a delivery date.',
      availableTools: [
        {
          name: 'get_order',
          description: 'Read an order by ID',
          inputSchema: {
            type: 'object',
            properties: { orderId: { type: 'string' } },
            required: ['orderId'],
          },
        },
        { name: 'list_orders', description: 'List recent orders' },
      ],
      steps: [
        {
          tool: 'get_order',
          args: { orderId: 'A-100' },
          output: { status: 'delayed', newDate: '2030-01-17' },
        },
      ],
    },
  ],
};

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function parse(text: string): { value?: DatasetInput; problems: string[] } {
  try {
    const value = JSON.parse(text);
    return { value, problems: datasetProblems(value) };
  } catch (error) {
    return { problems: [`This is not valid JSON: ${(error as Error).message}`] };
  }
}

const countOf = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? '' : 's'}`;

function DatasetEditor({ source }: { source?: Dataset }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<DatasetDraft>();
  const projects = useProjects();
  const [projectId, setProjectId] = useState(
    useSearchParams()[0].get('projectId') ?? source?.projectId,
  );
  const initial = useMemo(
    () =>
      source ? fromDataset({ ...source, name: `${source.name} (copy)`.slice(0, 256) }) : EMPTY,
    [source],
  );
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);

  const clear = () => {
    setProblems([]);
    setError(undefined);
  };

  const readForm = async () => {
    try {
      return toDataset(await form.validateFields());
    } catch {
      setProblems(['Complete the fields marked in the form.']);
      return undefined;
    }
  };

  const changeMode = async (next: 'form' | 'json') => {
    clear();
    if (next === 'json') {
      // An untouched form has nothing to keep, so it gives way to an example.
      if (!source && !form.isFieldsTouched()) setText(pretty(EXAMPLE));
      else {
        const value = await readForm();
        if (!value) return;
        setText(pretty(value));
      }
    } else if (!text.trim()) {
      form.setFieldsValue(EMPTY);
    } else {
      const result = parse(text);
      if (result.problems.length) return setProblems(result.problems);
      form.setFieldsValue(fromDataset(result.value));
    }
    setMode(next);
  };

  const openFile = async (file: File) => {
    clear();
    if (file.size > MAX_DATASET_BYTES) {
      return setProblems(['The file is larger than 12 MiB. Split the dataset.']);
    }
    const content = await file.text();
    setText(content);
    setMode('json');
    setProblems(parse(content).problems);
  };

  const submit = async () => {
    clear();
    let value: DatasetInput;
    if (mode === 'json') {
      const result = parse(text);
      if (result.problems.length) return setProblems(result.problems);
      value = result.value;
    } else {
      value = await readForm();
      if (!value) return;
      const found = datasetProblems(value);
      if (found.length) return setProblems(found);
    }
    setSaving(true);
    try {
      const created = await createDataset({ ...value, projectId: projectId ?? value.projectId });
      message.success('Dataset created');
      navigate(`/datasets/${encodeURIComponent(created.id)}`);
    } catch (reason) {
      setError(reason as ApiError);
      setSaving(false);
    }
  };

  const summary = useMemo(() => {
    if (mode !== 'json') return undefined;
    const { value, problems: found } = parse(text);
    return found.length
      ? undefined
      : `${countOf(value.cases.length, 'case')} and ${countOf(value.references.length, 'reference')}`;
  }, [mode, text]);

  return (
    <div style={{ maxWidth: 860 }}>
      <Space style={{ marginBottom: 16 }} wrap>
        Project <ProjectSelect projects={projects.data} value={projectId} onChange={setProjectId} />
        <Segmented
          aria-label="How to write the dataset"
          value={mode}
          onChange={(next) => changeMode(next as 'form' | 'json')}
          options={[
            { value: 'form', label: 'Form' },
            { value: 'json', label: 'JSON' },
          ]}
        />
        <Upload
          accept=".json,application/json"
          showUploadList={false}
          beforeUpload={(file) => {
            openFile(file);
            return false;
          }}
        >
          <Button icon={<FontAwesomeIcon icon={faFileArrowUp} />}>Open JSON file</Button>
        </Upload>
      </Space>

      <Form
        form={form}
        layout="vertical"
        initialValues={initial}
        scrollToFirstError
        style={{ display: mode === 'form' ? undefined : 'none' }}
      >
        <DatasetFields form={form} />
      </Form>

      {mode === 'json' && (
        <div style={{ marginBottom: 12 }}>
          <Input.TextArea
            aria-label="Dataset in JSON"
            className="code-input"
            spellCheck={false}
            autoSize={{ minRows: 16, maxRows: 32 }}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {summary && <Typography.Text type="secondary">{summary}</Typography.Text>}
        </div>
      )}

      <SubmitError
        title="The dataset was not created"
        error={error}
        problems={problems}
        uncertain="It may have been created anyway. Look at the list of datasets before you try again."
      />
      <Space>
        <Button type="primary" loading={saving} onClick={submit}>
          Create dataset
        </Button>
        <Button onClick={() => navigate('/datasets')}>Cancel</Button>
      </Space>
    </div>
  );
}

function Source({ id }: { id: string }) {
  const resource = useResource(`dataset:${id}`, (signal) => getDataset(id, signal));
  return (
    <ResourceState resource={resource}>
      {(dataset) => <DatasetEditor source={dataset} />}
    </ResourceState>
  );
}

function NewDatasetPage() {
  const from = useSearchParams()[0].get('from');
  return (
    <AuthorOnly>
      <div style={{ padding: 10 }}>
        <PageHeader
          trail={[{ label: 'Datasets', to: '/datasets' }]}
          title="New dataset"
          details="A dataset cannot be edited once it is created. To correct it, make a copy."
        />
        {from ? <Source key={from} id={from} /> : <DatasetEditor />}
      </div>
    </AuthorOnly>
  );
}

export default NewDatasetPage;
