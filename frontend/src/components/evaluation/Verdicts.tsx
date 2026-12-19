import { Tag, Tooltip, theme } from 'antd';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faBan,
  faCheck,
  faEllipsis,
  faExclamation,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import type { Turn } from '../../api';
import { verdictStrip, type Outcome } from '../../lib/visual';

/** Icon and words go with every color, so that none of them depends on color alone. */
const LOOK: Record<
  Outcome,
  { icon: IconDefinition; run: string; turn: string; tag: string }
> = {
  fail: { icon: faXmark, run: 'Failed', turn: 'Fail', tag: 'red' },
  review: { icon: faExclamation, run: 'To review', turn: 'Review', tag: 'orange' },
  pending: { icon: faEllipsis, run: 'No outcome yet', turn: 'Pending', tag: 'default' },
  cancelled: { icon: faBan, run: 'Cancelled', turn: 'Cancelled', tag: 'default' },
  pass: { icon: faCheck, run: 'Passed', turn: 'Pass', tag: 'success' },
};

export const outcomeLabel = (outcome: Outcome) => LOOK[outcome].run;
export const verdictLabel = (outcome: Outcome) => LOOK[outcome].turn;

export function useOutcomeColors() {
  const { token } = theme.useToken();
  return (outcome: Outcome) => {
    switch (outcome) {
      case 'pass':
        return {
          solid: token.colorSuccess,
          background: token.colorSuccessBg,
          border: token.colorSuccessBorder,
        };
      case 'review':
        return {
          solid: token.colorWarning,
          background: token.colorWarningBg,
          border: token.colorWarningBorder,
        };
      case 'fail':
        return {
          solid: token.colorError,
          background: token.colorErrorBg,
          border: token.colorErrorBorder,
        };
      default:
        return {
          solid: token.colorTextQuaternary,
          background: token.colorFillQuaternary,
          border: token.colorBorder,
        };
    }
  };
}

export const OutcomeIcon = ({ outcome, size = 10 }: { outcome: Outcome; size?: number }) => {
  const colors = useOutcomeColors();
  return (
    <FontAwesomeIcon
      aria-hidden
      fixedWidth
      icon={LOOK[outcome].icon}
      style={{ fontSize: size, color: colors(outcome).solid }}
    />
  );
};

export function OutcomeTag({ outcome }: { outcome: Outcome }) {
  return (
    <Tag color={LOOK[outcome].tag} style={{ marginInlineEnd: 0 }}>
      <FontAwesomeIcon aria-hidden icon={LOOK[outcome].icon} style={{ marginRight: 5 }} />
      {LOOK[outcome].run}
    </Tag>
  );
}

/** The verdicts of a run in order, small enough for a table row. */
export function VerdictStrip({ turns, max }: { turns: Turn[]; max?: number }) {
  const colors = useOutcomeColors();
  if (!turns.length) return <>—</>;
  const cells = verdictStrip(turns, max);
  const text = cells
    .map(({ from, to, verdict }) =>
      from === to
        ? `turn ${from} ${verdictLabel(verdict).toLowerCase()}`
        : `turns ${from} to ${to} ${verdictLabel(verdict).toLowerCase()}`,
    )
    .join(', ');
  return (
    <span role="img" aria-label={`Verdicts: ${text}`} className="verdict-strip">
      {cells.map(({ from, to, verdict }) => (
        <Tooltip
          key={from}
          title={
            from === to
              ? `Turn ${from}: ${verdictLabel(verdict)}`
              : `Turns ${from} to ${to}, most urgent: ${verdictLabel(verdict)}`
          }
        >
          <span
            className="verdict-cell"
            style={{
              backgroundColor: colors(verdict).background,
              borderColor: colors(verdict).border,
            }}
          >
            <OutcomeIcon outcome={verdict} size={9} />
          </span>
        </Tooltip>
      ))}
    </span>
  );
}
