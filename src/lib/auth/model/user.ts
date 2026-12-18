import type { Connection } from '#lib/auth/model/connection.ts';
import { PicsurePrivileges } from '#lib/auth/model/privilege.ts';

export interface User {
  uuid?: string;
  email?: string;
  userId?: string;
  privileges?: string[];
  queryScopes?: string[];
  token?: string;
  acceptedTOS?: boolean;
  /** The consents (e.g. `phs000007.c1`) the user may query. */
  readonly consents?: string[];
}

export function isTopAdmin(user: User): boolean {
  return user.privileges?.includes(PicsurePrivileges.SUPER) ?? false;
}

export interface ExtendedUser extends User {
  subject?: string;
  connection: string;
  generalMetadata: string;
  active: boolean;
  roles: string[];
}

export interface OktaUser extends User {
  readonly oktaIdToken: string;
}

export interface UserRequest extends User {
  connection?: Connection;
  generalMetadata: string;
  active: boolean;
  /** PSAMA reads only each role's uuid. */
  roles?: { uuid: string }[];
}
