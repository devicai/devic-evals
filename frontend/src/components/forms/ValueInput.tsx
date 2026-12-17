import { Input, Segmented } from 'antd';
import { valueProblem, type ValueDraft } from '../../lib/drafts';

/** A value that can be anything. People choose if they write text or JSON. */
export function ValueInput({
  id,
  value,
  onChange,
  rows = 3,
  label,
}: {
  id?: string;
  value?: ValueDraft;
  onChange?: (value: ValueDraft) => void;
  rows?: number;
  label: string;
}) {
  const { format = 'text', text = '' } = value ?? {};
  return (
    <div>
      <Segmented<ValueDraft['format']>
        size="small"
        aria-label={`Format of ${label.toLowerCase()}`}
        style={{ marginBottom: 4 }}
        value={format}
        onChange={(next) => onChange?.({ format: next, text })}
        options={[
          { value: 'text', label: 'Text' },
          { value: 'json', label: 'JSON' },
        ]}
      />
      <Input.TextArea
        id={id}
        aria-label={label}
        className={format === 'json' ? 'code-input' : undefined}
        autoSize={{ minRows: rows, maxRows: 16 }}
        value={text}
        spellCheck={format === 'text'}
        onChange={(event) => onChange?.({ format, text: event.target.value })}
      />
    </div>
  );
}

export const valueRule = {
  validator: (_: unknown, value?: ValueDraft) => {
    const problem = valueProblem(value);
    return problem ? Promise.reject(new Error(problem)) : Promise.resolve();
  },
};
