// The /api/v1/log proxy forwards only these, so a new event type has to be added here first.
export const LOG_EVENT_TYPES = [
  'SEARCH',
  'QUERY',
  'ACTION',
  'EXPORT',
  'NAVIGATION',
  'LOGIN',
  'AUTH_LOGIN',
  'FILTER',
  'AUTH',
  'ERROR',
  'DOWNLOAD',
  'DATASET',
  'DATA',
] as const;

export type LogEventType = (typeof LOG_EVENT_TYPES)[number];

export interface LogEvent {
  _time?: string;
  event_type: LogEventType;
  action?: string;
  session_id?: string;
  user_id?: string;
  user_id_provider?: string;
  user_name?: string;
  user_email?: string;
  user_country_name?: string;
  user_org?: string;
  nih_ico?: string;
  cadr_name?: string;
  eRA_commons_id?: string;
  user_permission_group?: string;
  user_uuid?: string;
  user_subject?: string;
  idp?: string;
  logged_in?: boolean;
  roles?: string[];
  app?: string;
  platform?: string;
  environment?: string;
  client_type?: string;
  hostname?: string;
  request_id?: string;
  method?: string;
  url?: string;
  query_string?: string;
  src_ip?: string;
  dest_ip?: string;
  dest_port?: number;
  http_user_agent?: string;
  http_content_type?: string;
  status?: number;
  bytes?: number;
  duration?: number;
  referrer?: string;
  associated_study?: string[];
  metadata?: Record<string, unknown>;
  error?: Record<string, unknown>;
}
