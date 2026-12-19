// Request and response shapes shared by the API and the web app. Kept apart
// from the Library entry point so the API never loads browser-only code.

/** Where the API is served, on the web app's own origin (ADR-0006). */
export const API_BASE_PATH = "/api/v1";

export {
  ACCESS_TOKEN_LIFETIME,
  ACCOUNT_PATH,
  API_ERRORS,
  ApiError,
  AUTH_PATHS,
  DEVICE_KINDS,
  DeviceDescription,
  DeviceId,
  DeviceKind,
  EmailAddress,
  MagicLinkRequest,
  MagicLinkResponse,
  SessionResponse,
  SIGN_IN_LINK_LIFETIME,
  SIGN_IN_LINK_PATH,
  SIGN_IN_LINK_TOKEN,
  VerifyRequest,
} from "./auth";
export { AccountDevice, DeviceParams, DEVICES_PATH, DevicesResponse } from "./devices";
export { HealthResponse } from "./health";
export {
  BOOK_TEXT_LIMIT,
  BookIdChange,
  ChangeStamp,
  ContentHash,
  HIGHLIGHT_COLOURS,
  isNewerChange,
  PULL_LIMIT,
  PullQuery,
  PullResponse,
  PUSH_LIMIT,
  READER_THEMES,
  type SharedReadingSetting,
  SYNCED_PAGE_TURN_STYLES,
  PushedBook,
  PushedBookChange,
  PushedBookmark,
  PushedBookOnDevice,
  PushedHighlight,
  PushedHighlightChange,
  PushedReadingPosition,
  PushedReadingSetting,
  PushRequest,
  PushResponse,
  START_CURSOR,
  SYNC_PATH,
  SyncCursor,
  SyncedBook,
  SyncedBookmark,
  SyncedBookStatus,
  SyncedHighlight,
  SyncedLocation,
  SyncedRange,
  SyncedReadingPosition,
  SyncedReadingSetting,
  TYPEFACES,
} from "./sync";
