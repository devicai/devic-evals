import { Avatar, Card, Popover, Menu } from 'antd';
import Meta from 'antd/es/card/Meta';
import { useNavigate } from 'react-router';
import { useSession } from '../../../context/SessionContext';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faAngleDown,
  faAngleUp,
  faArrowRightFromBracket,
  faGear,
  faBook,
} from '@fortawesome/free-solid-svg-icons';

/**
 * Sidebar footer — matches Devic's SidebarFooter exactly.
 *
 * Structure:
 *   - Avatar (initials or image)
 *   - Kind of access + scope (ellipsis on overflow)
 *   - Up/down chevrons hint indicating a popover
 *   - Popover: access header + menu (Settings, Documentation, Log Out). Log Out
 *     forgets the API key of this tab, so it only appears when there is one.
 */

/** This client has no users: the identity is the API key and its scope. */
function useIdentity() {
  const { session, hasKey } = useSession();
  const scope = Object.values(session?.scope ?? {}).join(', ');
  return {
    name: !session
      ? 'Not connected'
      : session.authenticated
        ? 'API key access'
        : 'Local access',
    detail: scope || session?.roles.join(', ') || 'Open settings',
    hasKey,
  };
}

function FooterPopoverContent() {
  const navigate = useNavigate();
  const identity = useIdentity();
  const { setKey } = useSession();
  return (
    <Menu
      style={{ width: 200, border: 'none', padding: 0 }}
      selectedKeys={[]}
      items={[
        {
          key: 'profile',
          label: (
            <div
              style={{
                padding: '5px 0',
                cursor: 'default',
                lineHeight: 1.2,
              }}
            >
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 500,
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                }}
              >
                {identity.name}
              </div>
              <div
                style={{
                  fontSize: 11,
                  opacity: 0.65,
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                }}
              >
                {identity.detail}
              </div>
            </div>
          ),
          disabled: true,
        },
        { type: 'divider' },
        {
          key: 'settings',
          icon: <FontAwesomeIcon icon={faGear} />,
          label: 'Settings',
          onClick: () => navigate('/settings'),
        },
        {
          key: 'documentation',
          icon: <FontAwesomeIcon icon={faBook} />,
          label: 'Documentation',
          onClick: () => window.open('https://docs.devic.ai', '_blank', 'noopener'),
        },
        ...(identity.hasKey
          ? [
              {
                key: 'logout',
                icon: <FontAwesomeIcon icon={faArrowRightFromBracket} />,
                label: 'Log Out',
                onClick: () => {
                  setKey('');
                  navigate('/settings');
                },
              },
            ]
          : []),
      ]}
    />
  );
}

export function SidebarFooter() {
  const identity = useIdentity();
  return (
    <div
      style={{
        width: '100%',
        cursor: 'pointer',
      }}
    >
      <Popover
        placement="right"
        arrow={false}
        content={<FooterPopoverContent />}
      >
        <Card
          style={{
            width: '100%',
            backgroundColor: 'transparent',
            padding: 0,
            borderRadius: 8,
          }}
          styles={{ body: { padding: 10 } }}
        >
          <Meta
            avatar={
              <Avatar>
                {identity.name
                  ?.split(' ')
                  ?.map((w) => w[0]?.toUpperCase())
                  ?.slice(0, 2)
                  ?.join('') || ''}
              </Avatar>
            }
            style={{ fontSize: 12 }}
            description={
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                }}
              >
                <div
                  style={{
                    flex: 1,
                    marginRight: 8,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {identity.name}
                  </div>
                  <div
                    style={{
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {identity.detail}
                  </div>
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                  }}
                >
                  <FontAwesomeIcon icon={faAngleUp} />
                  <FontAwesomeIcon icon={faAngleDown} />
                </div>
              </div>
            }
          />
        </Card>
      </Popover>
    </div>
  );
}
