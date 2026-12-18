// Public surface of the jobs module (ADR-0015). Other modules never import it: buildApp wires handlers and
// passes `enqueue` into finalisers, so modules stay decoupled from the queue.
export {
  backoffMs,
  createJobs,
  periodKey,
  purgeFailedJobs,
  type ClaimedJob,
  type JobContext,
  type JobHandler,
  type JobPayload,
  type Jobs,
  type JobsDeps,
  type NewJob,
  type PeriodicTask,
  type RunResult,
  type Writer,
} from './queue'
export { job, jobSchedule } from './tables'
