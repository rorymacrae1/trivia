// The parts of Sentry that are used, so the rest (replay, tracing, feedback) stays out of the chunk.
export {
  BrowserClient,
  defaultStackParser,
  httpContextIntegration,
  linkedErrorsIntegration,
  makeFetchTransport,
  Scope,
} from '@sentry/browser'
